import { describe, expect, it } from 'vitest'
import { getCurrentLyricIndex, getLyricLines, mergeLyrics, parseYrc } from './lyrics'

describe('mergeLyrics', () => {
  it('pairs timed translations with their matching lyric lines', () => {
    expect(mergeLyrics(
      '[00:01.20]first line\n[00:03.500]second line',
      '[00:01.200]第一句\n[00:04.00]未匹配翻译',
    )).toEqual([
      { time: 1200, text: 'first line', translation: '第一句' },
      { time: 3500, text: 'second line', translation: '' },
    ])
  })

  it('expands multiple timestamps attached to one lyric line', () => {
    expect(mergeLyrics('[00:05.1][00:06.25]repeated')).toEqual([
      { time: 5100, text: 'repeated', translation: '' },
      { time: 6250, text: 'repeated', translation: '' },
    ])
  })

  it('parses YRC line and word timestamps in milliseconds', () => {
    expect(parseYrc('[5000,2000](5000,500,0)Hello(5500,1000,0) world')).toEqual([
      {
        time: 5000,
        duration: 2000,
        text: 'Hello world',
        translation: '',
        words: [
          { time: 5000, duration: 500, text: 'Hello' },
          { time: 5500, duration: 1000, text: ' world' },
        ],
      },
    ])
  })

  it('prefers YRC rows and pairs slash-marked LRC translations by timestamp', () => {
    expect(getLyricLines(
      '[00:05.20]fallback line',
      '[00:05.20]//译文/',
      '[5200,1200](5200,500,0)Timed(5700,500,0) line',
    )).toEqual([
      {
        time: 5200,
        duration: 1200,
        text: 'Timed line',
        translation: '译文',
        words: [
          { time: 5200, duration: 500, text: 'Timed' },
          { time: 5700, duration: 500, text: ' line' },
        ],
      },
    ])
  })

  it('selects the latest lyric row that has started at the playback time', () => {
    const lines = mergeLyrics('[00:05.20]first\n[00:08.10]second')
    expect(getCurrentLyricIndex(lines, 8099)).toBe(0)
    expect(getCurrentLyricIndex(lines, 8100)).toBe(1)
    expect(getCurrentLyricIndex(lines, 4000)).toBe(-1)
  })
})
