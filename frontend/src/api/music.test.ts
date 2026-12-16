import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  downloadSong,
  downloadSongWithFilename,
  getApiPath,
  getArtist,
  getServerStats,
  getSongSource,
  getToplists,
  parseCollection,
  parseSong,
  searchMusic,
} from './music'

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('music API client', () => {
  it('keeps the request identifier for JSON and file download errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({
        success: false, status: 500, message: '暂时连不上网易云音乐，请稍后重试',
        error_code: 'upstream_connection', request_id: 'abc123',
      }),
    }))
    for (const call of [() => parseSong('7', 'standard'), () => downloadSong(7, 'standard')]) {
      await expect(call()).rejects.toThrow('错误类别：上游连接失败\n请求编号：abc123')
    }
  })

  it('posts search terms to the lowercase search endpoint and unwraps the response', async () => {
    const rows = [{ id: 7, name: 'Sample', artists: 'Artist', album: 'Record', picUrl: '' }]
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ status: 200, success: true, message: '搜索完成', data: rows }),
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await searchMusic('周杰伦', 30)

    expect(fetchMock).toHaveBeenCalledWith('/search', expect.objectContaining({
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: 'keyword=%E5%91%A8%E6%9D%B0%E4%BC%A6&limit=30&with_duration=1',
    }))
    expect(result).toEqual(rows)
  })

  it('uses only lowercase paths for core and extension API calls', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, data: { id: 7 } }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, data: { playlist: { name: 'List' } } }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, data: { album: { name: 'Album' } } }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, data: { artist: { name: 'Artist', pic: '' }, tracks: [] } }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, data: [] }) })
    vi.stubGlobal('fetch', fetchMock)

    await parseSong('7', 'lossless')
    await parseCollection('playlist', '8')
    await parseCollection('album', '9')
    await getArtist('10')
    await getToplists()

    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      '/song',
      '/playlist?id=8&with_duration=1',
      '/album?id=9&with_duration=1',
      '/artist?id=10&with_duration=1',
      '/toplist',
    ])
  })

  it('surfaces API errors from the Flask response envelope', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ status: 503, success: false, message: 'Upstream unavailable' }),
    }))

    await expect(searchMusic('missing', 30)).rejects.toThrow('Upstream unavailable')
  })

  it('requests only the replacement source and returns its actual quality', async () => {
    const source = { url: '/audio.flac', level: 'lossless', size_formatted: '25 MB' }
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, data: source }),
    })
    vi.stubGlobal('fetch', fetchMock)

    await expect(getSongSource(7, 'hires')).resolves.toEqual(source)
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith('/song', expect.objectContaining({
      method: 'POST',
      body: 'id=7&level=hires&type=url',
    }))
  })

  it('reports a readable error when an API route returns HTML instead of JSON', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => { throw new SyntaxError("Unexpected token '<'") },
    }))

    await expect(searchMusic('missing', 30)).rejects.toThrow('接口返回了非 JSON 响应')
  })

  it('sends selected metadata fields using the Flask Download form contract', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      blob: async () => new Blob(['audio']),
    })
    vi.stubGlobal('fetch', fetchMock)

    await downloadSong(7, 'lossless', ['name', 'artist'])

    expect(fetchMock).toHaveBeenCalledWith('/download', expect.objectContaining({
      method: 'POST',
      body: 'id=7&quality=lossless&meta_fields=name%2Cartist&format=task',
    }))
  })

  it('uses the Flask sentinel when metadata is disabled or every field is cleared', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      blob: async () => new Blob(['audio']),
    })
    vi.stubGlobal('fetch', fetchMock)

    await downloadSong(7, 'standard', [])

    expect(fetchMock).toHaveBeenCalledWith('/download', expect.objectContaining({
      body: 'id=7&quality=standard&meta_fields=none&format=task',
    }))
  })

  it('polls for tagged audio and reports both byte transfers', async () => {
    const reply = (data: object, status = 200) => Response.json({ success: true, data }, { status })
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(reply({ task_id: 'abc' }, 202))
      .mockResolvedValueOnce(reply({ stage: 'downloading', received: 25, total: 100 }))
      .mockResolvedValueOnce(reply({ stage: 'tagging' }))
      .mockResolvedValueOnce(reply({ stage: 'ready' }))
      .mockResolvedValueOnce(new Response('audio', { headers: { 'content-length': '5' } }))
    vi.stubGlobal('fetch', fetchMock)
    const report = vi.fn()
    const file = await downloadSongWithFilename(7, 'lossless', ['artist'], report)
    expect(file.blob.size).toBe(5)
    expect(report).toHaveBeenCalledWith(expect.objectContaining({ percent: 25 }))
    expect(report).toHaveBeenCalledWith({ label: '写入元数据' })
    expect(report).toHaveBeenLastCalledWith(expect.objectContaining({ percent: 100 }))
    expect(fetchMock.mock.calls.at(-1)?.[1].body).toBe('task_id=abc&action=file')
  })

  it('replays only the interrupted operation with the original key, task and offset', async () => {
    vi.useFakeTimers()
    const timeout = () => new Response('gateway timeout', { status: 522 })
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(timeout())
      .mockResolvedValueOnce(Response.json({ data: { task_id: 'abc' } }, { status: 202 }))
      .mockResolvedValueOnce(timeout())
      .mockResolvedValueOnce(Response.json({ data: { stage: 'ready' } }))
      .mockResolvedValueOnce(timeout())
      .mockResolvedValueOnce(new Response('audio'))
      .mockResolvedValueOnce(Response.json({ success: true }))
    vi.stubGlobal('fetch', fetchMock)
    const report = vi.fn()
    const result = downloadSongWithFilename(7, 'sky', [], report, {})
    await vi.runAllTimersAsync()
    expect((await result).blob.size).toBe(5)
    const bodies = fetchMock.mock.calls.map(call => call[1].body)
    expect(bodies[0]).toContain('request_key=')
    expect(bodies).toEqual([bodies[0], bodies[0], 'task_id=abc&action=status', 'task_id=abc&action=status',
      'task_id=abc&action=read&offset=0', 'task_id=abc&action=read&offset=0', 'task_id=abc&action=complete'])
    expect(report).toHaveBeenCalledWith({ label: expect.stringContaining('查询进度遇到 522') })
  })

  it('limits edge retries and retains the edge request identifier', async () => {
    vi.useFakeTimers()
    const mock = vi.fn(async () => new Response('', { status: 522, headers: { 'eo-log-uuid': '12345' } }))
    vi.stubGlobal('fetch', mock)
    const result = downloadSongWithFilename(7, 'sky', [], vi.fn(), { token: 'abc' })
    const check = expect(result).rejects.toThrow(/查询进度失败.*4 次\n下载失败 \(522\)\nEdgeOne 请求编号：12345/)
    await vi.runAllTimersAsync()
    await check
    expect(mock).toHaveBeenCalledTimes(5)
  })

  it.each([401, 410, 502])('does not replay terminal task responses (%i)', async status => {
    const mock = vi.fn().mockResolvedValue(Response.json({ success: false, message: '任务异常' }, { status }))
    vi.stubGlobal('fetch', mock)
    await expect(downloadSongWithFilename(7, 'sky', [], vi.fn(), { token: 'abc' })).rejects.toThrow('任务异常')
    expect(mock).toHaveBeenCalledTimes(1)
  })

  it('rejects incomplete files so the user can retry', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('abc', { headers: { 'content-length': '5' } })))
    await expect(downloadSongWithFilename(7, 'lossless', [], vi.fn())).rejects.toThrow('不完整')
  })

  it('preserves the server filename from Content-Disposition', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ 'content-disposition': "attachment; filename*=UTF-8''Artist%20-%20Song.mp3" }),
      blob: async () => new Blob(['audio']),
    }))

    const result = await downloadSongWithFilename(7, 'lossless', ['name'])

    expect(result.filename).toBe('Artist - Song.mp3')
    expect(result.blob).toBeInstanceOf(Blob)
  })

  it.each(['', '<html>Bad Gateway</html>'])('shows the HTTP status for a non-JSON download error (%j)', async (body) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { status: 502 })))

    await expect(downloadSongWithFilename(7, 'sky')).rejects.toThrow('下载失败 (502)')
  })

  it('preserves the API message for a failed download', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      Response.json({ success: false, message: '无法获取音乐下载链接' }, { status: 404 }),
    ))

    await expect(downloadSongWithFilename(7, 'sky')).rejects.toThrow('无法获取音乐下载链接')
  })

  it('records download requests in local endpoint stats', async () => {
    localStorage.clear()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(['audio']) }))

    await downloadSong(7, 'standard')

    expect(JSON.parse(localStorage.getItem('ct_stats') || '{}')).toEqual({
      total: 1,
      endpoints: { '/download': 1 },
    })
  })

  it('reads server statistics through GET /stats', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, data: { total: 2 } }),
    })
    vi.stubGlobal('fetch', fetchMock)

    await expect(getServerStats()).resolves.toEqual({ total: 2 })
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith('/stats', undefined)
  })

  it('normalizes a configured debug API base', () => {
    expect(getApiPath('/search', { debug: true, apiBase: 'http://localhost:3000/' }))
      .toBe('http://localhost:3000/search')
    expect(getApiPath('/search', { debug: false, apiBase: 'http://localhost:3000/' })).toBe('/search')
  })

  it('routes JSON requests to the configured debug API base', async () => {
    localStorage.setItem('ct_settings', JSON.stringify({ debug: true, apiBase: 'http://localhost:3000/' }))
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, data: [] }),
    })
    vi.stubGlobal('fetch', fetchMock)

    await searchMusic('query')

    expect(fetchMock).toHaveBeenCalledWith('http://localhost:3000/search', expect.any(Object))
  })
})
