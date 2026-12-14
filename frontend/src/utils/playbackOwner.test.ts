import { expect, it, vi } from 'vitest'
import { playbackOwner } from './playbackOwner'

it('protects the latest owner even before a delayed notification arrives', () => {
  const pause = vi.fn()
  const a = playbackOwner('two-tabs', pause)
  const b = playbackOwner('two-tabs', vi.fn())
  a.mount()
  b.mount()
  try {
    a.claim()
    b.claim()
    expect(a.privateTab()).toBe(true)
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('pageshow'))
    expect(pause).toHaveBeenCalledTimes(1)
    a.release()
    expect(b.privateTab()).toBe(false)
    b.release()
    expect(a.privateTab()).toBe(true)
    a.claim()
    expect(a.privateTab()).toBe(false)
    expect(b.privateTab()).toBe(true)
  } finally {
    a.dispose()
    b.dispose()
  }
})
