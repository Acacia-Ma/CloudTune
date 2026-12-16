import { describe, expect, it } from 'vitest'
import type { Track } from '../types/music'
import {
  createCollectionArchive,
  createSingleSongArchive,
  formatTrackFilename,
  getFileExtension,
  uniqueZipFilename,
} from './downloads'

const track: Track = { id: 7, name: 'Blue Bird', artists: 'Ikimono-gakari' }

describe('download helpers', () => {
  it.each([
    ['audio/m4a', 'm4a'],
    ['audio/mp4', 'mp4'],
    ['audio/opus', 'opus'],
  ])('keeps the %s format in its file extension', (mime, extension) => {
    expect(getFileExtension(mime)).toBe(extension)
  })

  it('gives repeated tracks distinct ZIP filenames', () => {
    const used = new Set<string>()

    expect(uniqueZipFilename(track, 'audio/mp3', used)).toBe('Ikimono-gakari - Blue Bird [7].mp3')
    expect(uniqueZipFilename(track, 'audio/mp3', used)).toBe('Ikimono-gakari - Blue Bird [7] (2).mp3')
  })

  it('keeps server response filenames in ZIP mode while resolving collisions', () => {
    const used = new Set<string>()
    expect(uniqueZipFilename(track, 'audio/mp3', used, 'server', 'From Server.mp3')).toBe('From Server [7].mp3')
    expect(uniqueZipFilename(track, 'audio/mp3', used, 'server', 'From Server.mp3')).toBe('From Server [7] (2).mp3')
  })

  it.each([
    ['server', 'Blue Bird.mp3'],
    ['name', 'Blue Bird.mp3'],
    ['artist-name', 'Ikimono-gakari - Blue Bird.mp3'],
    ['name-artist', 'Blue Bird - Ikimono-gakari.mp3'],
  ] as const)('formats %s filenames', (mode, expected) => {
    expect(formatTrackFilename(track, 'audio/mp3', mode)).toBe(expected)
  })

  it('finishes the current ZIP entry and skips remaining requests after stop', async () => {
    const calls: (string | number)[] = []
    let stop = false
    const result = await createCollectionArchive([track, { ...track, id: 8 }], 'standard', [], async id => {
      calls.push(id)
      stop = true
      return new Blob(['audio'])
    }, undefined, undefined, undefined, undefined, () => stop)
    expect(calls).toEqual([track.id])
    expect(result.packedTracks).toEqual([track])
    expect(result.archive.size).toBeGreaterThan(5)
  })

  it('stops before adding files that would exceed the total ZIP size limit', async () => {
    const tracks: Track[] = [
      { id: 1, name: 'First' },
      { id: 2, name: 'Second' },
    ]

    const result = await createCollectionArchive(
      tracks,
      'lossless',
      ['none'],
      async (id) => new Blob([String(id)], { type: 'audio/mp3' }),
      1,
    )

    expect(result.fileCount).toBe(1)
    expect(result.sizeLimitReached).toBe(true)
    expect(result.packedTracks).toEqual([tracks[0]])
  })

  it('uses per-track server filenames when the ZIP helper receives response headers', async () => {
    const result = await createCollectionArchive(
      [track],
      'lossless',
      ['name'],
      async () => ({ blob: new Blob(['audio'], { type: 'audio/mp3' }), filename: 'Original Server Name.mp3' }),
      undefined,
      'server',
    )
    const contents = new TextDecoder().decode(await result.archive.arrayBuffer())
    expect(contents).toContain('Original Server Name [7].mp3')
  })

  it('includes audio, timed lyrics, and song information in a single-song archive', async () => {
    const archive = await createSingleSongArchive({
      id: 7, name: 'Blue Bird', ar_name: 'Ikimono-gakari', al_name: 'Album', pic: '',
      url: 'https://audio.example/7.mp3', lyric: '', tlyric: '',
    }, new Blob(['audio'], { type: 'audio/mp3' }), { content: '[00:01.00]Line', extension: '.lrc' })
    const contents = new TextDecoder().decode(await archive.arrayBuffer())

    expect(contents).toContain('Blue Bird.mp3')
    expect(contents).toContain('Blue Bird.lrc')
    expect(contents).toContain('歌曲信息.txt')
    expect(contents).not.toContain('https://audio.example/')
    expect(contents).toContain('Ikimono-gakari')
  })
})
