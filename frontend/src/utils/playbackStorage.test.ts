import { it, expect, vi } from 'vitest'
import { fillSavedDurations, readPlayback, savePlayback } from './playbackStorage'

it('keeps queue and playback mode account-specific without persisting the media URL', () => {
  const song = { id: 7, name: 'A', url: '/private.mp3', lyric: 'private lyric', ar_name: 'test', al_name: '', size: '', level: 'standard', pic: '', tlyric: '', yrc: '' }
  savePlayback('qa:one', { song, source: 'Artist', strategy:'artist', queue: [song, { id: 8, name: 'B', heard:true }] },
    { back:['8'], forward:['7','99'], position: 42, duration: 200, loop: 'all', shuffle: [1,0] })
  expect(localStorage.getItem('qa:one')).not.toContain('private')
  expect(readPlayback('qa:two')).toBeUndefined()
  expect(readPlayback('qa:one')?.song).toMatchObject({ id: 7, url: '', resume: { position: 42, modes: { loop: 'all', shuffle: [1,0] } } })
  expect(readPlayback('qa:one')).toMatchObject({strategy:'artist',song:{resume:{modes:{back:['8'],forward:['7']}}}})
  expect(readPlayback('qa:one')?.queue[1].heard).toBe(true)
  localStorage.removeItem('qa:one')
})

it('backfills saved queue durations by ID in batches and keeps measured values', async () => {
  const tracks = Array.from({ length: 102 }, (_, id) => ({ id: id + 1, name: 'Song', durationMs: id === 0 ? 123000 : undefined }))
  const request = vi.fn(async (_url: string, init: RequestInit) => {
    const ids = JSON.parse(String(init.body)).ids as number[]
    return { ok: true, json: async () => ({ data: Object.fromEntries(ids.map(id => [id, id * 1000])) }) }
  })
  vi.stubGlobal('fetch', request)
  try {
    await fillSavedDurations(tracks, new AbortController().signal)
    expect(request.mock.calls.map(([, init]) => JSON.parse(String(init.body)).ids.length)).toEqual([100, 1])
    expect(tracks[0].durationMs).toBe(123000)
    expect(tracks[101].durationMs).toBe(102000)
  } finally {
    vi.unstubAllGlobals()
  }
})
