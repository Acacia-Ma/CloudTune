import { describe, expect, it } from 'vitest'
import type { SongDetails } from '../types/music'
import { buildLyricFile } from './lyricExport'

const song: SongDetails = {
  id: 1, name: 'Song', ar_name: 'Artist', al_name: 'Album', pic: '', level: 'lossless',
  url: '', size: '', lyric: '[00:05.20]First line\n[01:02.00]Second line', tlyric: '', yrc: '',
}

describe('buildLyricFile', () => {
  it.each(['lrc', 'srt'] as const)('saves untimed lyrics as TXT with a %s preference', (format) => {
    const lyric = '第一行\r\n\r\n第二行'
    expect(buildLyricFile({ ...song, lyric }, format)).toEqual({ content: lyric, extension: '.txt' })
  })

  it('exports the original timed lines as LRC', () => {
    expect(buildLyricFile(song, 'lrc')).toEqual({
      extension: '.lrc',
      content: '[00:05.20]First line\n[01:02.00]Second line',
    })
  })

  it('converts timed lyric rows to numbered SRT cues', () => {
    expect(buildLyricFile(song, 'srt')).toEqual({
      extension: '.srt',
      content: '1\n00:00:05,200 --> 00:01:02,000\nFirst line\n\n2\n00:01:02,000 --> 00:01:07,000\nSecond line',
    })
  })
})
