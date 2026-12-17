import { describe, expect, it } from 'vitest'
import { frequencyBands, spectrumMode } from './spectrum'

describe('player spectrum', () => {
  it.each([22050, 44100, 48000, 96000])('maps all 18 bars to valid FFT bins at %i Hz', rate => {
    const bands = frequencyBands(rate, 2048)
    expect(bands).toHaveLength(18)
    for (const { start, end } of bands) {
      expect(start).toBeGreaterThan(0)
      expect(end).toBeGreaterThan(start)
      expect(end).toBeLessThanOrEqual(1024)
    }
  })

  it('leaves playback untouched without an audio capture API', () => {
    expect(spectrumMode('https://m7.music.126.net/test.mp3')).toBeUndefined()
  })
})
