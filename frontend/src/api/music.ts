import { retryDownload, TemporaryDownloadError } from '../utils/downloadRetry'
import { readParts, storePart, type Transfer } from '../utils/transferCache'
import type {
  ApiEnvelope,
  Chart,
  CollectionDetails,
  ResultCollection,
  Preferences,
  ServerStats,
  SongDetails,
  Track,
} from '../types/music'
import { loadPreferences } from '../utils/preferences'
import { recordLocalStat } from '../utils/localStats'

export function getApiPath(path: string, preferences: Pick<Preferences, 'debug' | 'apiBase'> = loadPreferences()): string {
  const base = preferences.apiBase.trim().replace(/\/+$/, '')
  if (!preferences.debug || !base) return path
  return `${base}/${path.replace(/^\/+/, '')}`
}

function responseError(envelope: Partial<ApiEnvelope<unknown>> | null, fallback: string): Error {
  const message = envelope?.message?.trim() || fallback
  if (!envelope?.request_id) return new Error(message)
  const category = envelope.error_code === 'upstream_connection' ? '上游连接失败' : '服务处理失败'
  return new Error(`${message}\n错误类别：${category}\n请求编号：${envelope.request_id}`)
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  recordLocalStat(path)
  const response = await fetch(getApiPath(path), init)
  if (response.status === 401 && response.headers?.get('X-Music-Login') === 'required' && getApiPath(path) === path) window.location.assign('/access/login')
  let envelope: ApiEnvelope<T>
  try {
    envelope = await response.json() as ApiEnvelope<T>
  } catch {
    throw new Error('接口返回了非 JSON 响应，请检查 API 地址或开发代理配置')
  }
  if (!response.ok || !envelope.success) {
    throw responseError(envelope, `请求失败 (${response.status})`)
  }
  return envelope.data
}

function postForm<T>(path: string, values: Record<string, string | number>, signal?: AbortSignal): Promise<T> {
  const body = new URLSearchParams()
  Object.entries(values).forEach(([key, value]) => body.set(key, String(value)))
  return requestJson<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body: body.toString(),
    ...(signal ? { signal } : {}),
  })
}

function getJson<T>(path: string, values: Record<string, string | number> = {}): Promise<T> {
  const query = new URLSearchParams()
  Object.entries(values).forEach(([key, value]) => query.set(key, String(value)))
  return requestJson<T>(query.size ? `${path}?${query}` : path)
}

export function searchMusic(keyword: string, limit = 30): Promise<Track[]> {
  return postForm('/search', { keyword, limit, with_duration: 1 })
}

export function parseSong(url: string, level: string, signal?: AbortSignal): Promise<SongDetails> {
  return postForm('/song', { url, level, type: 'json' }, signal)
}

export interface SongSource {
  url: string | null
  level: string | null
  type?: string | null
  size_formatted: string
  is_trial?: boolean
  trial_duration?: number | null
}

export function getSongSource(id: string | number, level: string): Promise<SongSource> {
  return postForm('/song', { id, level, type: 'url' })
}

export async function parseCollection(kind: 'playlist' | 'album', id: string): Promise<ResultCollection> {
  const data = await getJson<{ playlist?: CollectionDetails; album?: CollectionDetails }>(
    kind === 'playlist' ? '/playlist' : '/album',
    { id, with_duration: 1 },
  )
  const collection = kind === 'playlist' ? data.playlist : data.album
  if (!collection) throw new Error('列表数据格式不正确')
  return {
    title: collection.name,
    subtitle: collection.creator || collection.artist,
    cover: collection.coverImgUrl,
    description: collection.description,
    tracks: collection.tracks || collection.songs || [],
  }
}

export async function getArtistRadio(songId: Track['id']) {
  const data = await postForm<{ songs: { ar?: { id: number }[] }[] }>('/song', { id: songId, type: 'name' })
  const artistId = data.songs?.[0]?.ar?.[0]?.id
  if (!artistId) return null
  return getArtist(String(artistId))
}

export async function getArtist(id: string): Promise<ResultCollection> {
  const data = await getJson<{ artist: { name: string; pic: string }; tracks: Track[] }>('/artist', { id, with_duration: 1 })
  return {
    title: data.artist.name,
    subtitle: '歌手热门歌曲',
    cover: data.artist.pic,
    tracks: data.tracks,
  }
}

export function getToplists(): Promise<Chart[]> {
  return getJson('/toplist')
}

export function getServerStats(): Promise<ServerStats> {
  return getJson('/stats')
}

export interface DownloadSongFile {
  blob: Blob
  filename: string | null
}

export interface DownloadProgress {
  label: string
  percent?: number
  speed?: string
}
export type ReportDownload = (progress: DownloadProgress) => void

function bytesProgress(label: string, received: number, total: number): DownloadProgress {
  const mb = (size: number) => (size / 1048576).toFixed(1)
  return {
    label: label + ' · ' + mb(received) + (total ? ' / ' + mb(total) : '') + ' MB',
    percent: total ? Math.min(100, Math.floor(100 * received / total)) : undefined,
  }
}

// Each transfer leg has its own clock. Never count cached bytes as network traffic.
function trackRate(label: string, initial?: number) {
  let last = initial
  let then = performance.now()
  let rate = 0
  return (received: number, total: number) => {
    const progress = bytesProgress(label, received, total)
    const now = performance.now()
    const seconds = (now - then) / 1000
    if (last == null || received < last || seconds > 5) {
      rate = 0
      last = received
      then = now
    } else if (seconds >= .7) {
      const measured = (received - last) / seconds
      rate = rate && measured ? rate * .6 + measured * .4 : measured
      last = received
      then = now
    }
    if (rate && (!total || received < total)) {
      const speed = rate >= 1048576 ? (rate / 1048576).toFixed(1) + ' MB/s' : Math.ceil(rate / 1024) + ' KB/s'
      const eta = Math.ceil((total - received) / rate)
      progress.speed = speed + (total ? ' · 本阶段约剩 ' + (eta < 60 ? eta + ' 秒' : Math.ceil(eta / 60) + ' 分钟') : '')
    }
    return progress
  }
}

async function receiveFile(response: Response, report?: ReportDownload, transfer?: Transfer, parts: Blob[] = []) {
  if (!response.body || !report) return response.blob()
  const offset = parts.reduce((n, part) => n + part.size, 0)
  const total = Number(response.headers.get('X-File-Size')) || Number(response.headers.get('content-length')) || 0
  const type = response.headers.get('content-type') || 'application/octet-stream'
  if (offset && (!total || offset + Number(response.headers.get('content-length')) !== total)) {
    throw new Error('续传文件长度不匹配，请重试')
  }
  if (transfer) Object.assign(transfer, { size: total, mime: type })
  const reader = response.body.getReader()
  let received = offset
  const receiving = trackRate('接收文件', offset)
  let committed = offset
  let lastUpdate = 0
  let token = transfer?.token
  let buffer: BlobPart[] = []
  for (;;) {
    const { done, value } = await reader.read()
    if (value) {
      buffer.push(value)
      received += value.byteLength
    }
    if (received > committed && (done || received - committed >= 1024 * 1024)) {
      const part = new Blob(buffer)
      parts.push(part)
      buffer = []
      if (token && !await storePart(token, committed, part)) token = undefined
      committed = received
    }
    if (done) break
    if (Date.now() - lastUpdate >= 100) {
      report(receiving(received, total))
      lastUpdate = Date.now()
    }
  }
  if (!received || (total && received !== total)) throw new TemporaryDownloadError('文件接收不完整，请重试')
  report(bytesProgress('接收文件', received, received))
  return new Blob(parts, { type })
}

export async function downloadSongWithFilename(id: string | number, quality: string, metaFields?: string[],
  report?: ReportDownload, transfer?: Transfer): Promise<DownloadSongFile> {
  const body = new URLSearchParams({ id: String(id), quality })
  if (metaFields) body.set('meta_fields', metaFields.length ? metaFields.join(',') : 'none')
  const endpoint = transfer?.token || transfer?.requestKey ? '/download' : getApiPath('/download')
  const asyncMode = endpoint === '/download'
  if (asyncMode) body.set('format', 'task')
  if (asyncMode && transfer) {
    transfer.requestKey ??= Array.from(crypto.getRandomValues(new Uint8Array(32)),
      n => n.toString(16).padStart(2, '0')).join('')
    body.set('request_key', transfer.requestKey)
  }

  async function post(params: URLSearchParams) {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: params.toString(),
    })
    if (response.status === 401 && response.headers?.get('X-Music-Login') === 'required' && endpoint === '/download') window.location.assign('/access/login')
    if (!response.ok) {
      const envelope = await response.json().catch(() => null)
      if (envelope?.success !== false && [408, 502, 503, 504, 520, 521, 522, 523, 524].includes(response.status)) {
        const trace = response.headers?.get('eo-log-uuid')
        const suffix = trace && /^[a-zA-Z0-9-]{1,80}$/.test(trace) ? '\nEdgeOne 请求编号：' + trace : ''
        throw new TemporaryDownloadError(`下载失败 (${response.status})` + suffix)
      }
      throw responseError(envelope, `下载失败 (${response.status})`)
    }
    return response
  }

  let response: Response | undefined
  let task_id = transfer?.token
  let parts: Blob[] = []
  if (!task_id) {
    recordLocalStat('/download')
    response = await retryDownload('创建任务', !!transfer?.requestKey, report, async () => {
      const result = await post(body)
      if (asyncMode && result.status === 202) {
        task_id = (await result.json()).data?.task_id
        if (!task_id) throw new Error('未获取到下载任务')
        if (transfer) transfer.token = task_id
      }
      return result
    })
  } else {
    parts = await readParts(task_id)
  }

  if (task_id) {
    const offset = parts.reduce((size, part) => size + part.size, 0)
    if (offset && offset === transfer?.size) {
      report?.(bytesProgress('已恢复文件', offset, offset))
      return { blob: new Blob(parts, { type: transfer.mime }), filename: transfer.filename ?? null }
    }
    const preparing = trackRate('服务器下载音频')
    const deadline = Date.now() + 30 * 60_000
    while (true) {
      if (Date.now() > deadline) throw new Error('下载任务等待超时，请重试')
      const params = new URLSearchParams({ task_id, action: 'status' })
      const { data: { stage, received, total } } = await retryDownload('查询进度', true, report,
        async () => (await post(params)).json())
      if (stage === 'ready') break
      if (stage === 'downloading') report?.(preparing(received, total))
      else if (stage === 'tagging') report?.({ label: '写入元数据' })
      else if (stage === 'queued') report?.({ label: '等待下载' })
      else if (stage === 'resolving') report?.({ label: '获取音源和歌词' })
      else throw new Error('下载任务异常，请重试')
      await new Promise(resolve => setTimeout(resolve, 1000))
    }
  }

  const token = task_id
  const file = await retryDownload('接收文件', !!(token && transfer), report, async attempt => {
    if (token) {
      if (attempt) parts = await readParts(token)
      const offset = parts.reduce((size, part) => size + part.size, 0)
      report?.(offset ? bytesProgress('继续接收文件', offset, transfer?.size || 0) : { label: '接收文件' })
      response = await post(new URLSearchParams(transfer
        ? { task_id: token, action: 'read', offset: String(offset) }
        : { task_id: token, action: 'file' }))
    }
    if (!response) throw new Error('未收到音频文件')
    return readAudio(response, report, transfer, parts)
  })
  if (task_id && transfer) {
    // If this receipt is lost, server retention still bounds the file lifetime.
    void post(new URLSearchParams({ task_id, action: 'complete' })).catch(() => {})
  }
  return file
}

async function readAudio(response: Response, report: ReportDownload | undefined, transfer: Transfer | undefined, parts: Blob[]) {
  const disposition = response.headers?.get('content-disposition') || ''
  const encodedName = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1]
  const quotedName = disposition.match(/filename="?([^";]+)"?/i)?.[1]
  let filename = encodedName || quotedName || null
  if (filename && encodedName) {
    try { filename = decodeURIComponent(filename) } catch { /* Keep the undecoded header value. */ }
  }
  if (transfer) transfer.filename = filename
  const blob = await receiveFile(response, report, transfer, parts)
  return { blob, filename }
}

export function downloadSong(id: string | number, quality: string, metaFields?: string[]): Promise<Blob> {
  return downloadSongWithFilename(id, quality, metaFields).then(({ blob }) => blob)
}
