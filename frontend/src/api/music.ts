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

export async function downloadSongWithFilename(id: string | number, quality: string, metaFields?: string[]): Promise<DownloadSongFile> {
  const body = new URLSearchParams({ id: String(id), quality })
  if (metaFields) body.set('meta_fields', metaFields.length ? metaFields.join(',') : 'none')
  recordLocalStat('/download')
  return fetch(getApiPath('/download'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body: body.toString(),
  }).then(async (response) => {
    if (response.status === 401 && response.headers?.get('X-Music-Login') === 'required' && getApiPath('/download') === '/download') window.location.assign('/access/login')
    if (!response.ok) {
      const envelope: Partial<ApiEnvelope<unknown>> | null = await response.json().catch(() => null)
      throw responseError(envelope, `下载失败 (${response.status})`)
    }
    const disposition = response.headers?.get('content-disposition') || ''
    const encodedName = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1]
    const quotedName = disposition.match(/filename="?([^";]+)"?/i)?.[1]
    let filename = encodedName || quotedName || null
    if (filename && encodedName) {
      try { filename = decodeURIComponent(filename) } catch { /* Keep the undecoded header value. */ }
    }
    return { blob: await response.blob(), filename }
  })
}

export function downloadSong(id: string | number, quality: string, metaFields?: string[]): Promise<Blob> {
  return downloadSongWithFilename(id, quality, metaFields).then(({ blob }) => blob)
}
