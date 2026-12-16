import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyMotion, motionEnabled, revealTheme } from './motion'

const root = document.documentElement
const original = Object.getOwnPropertyDescriptor(document, 'startViewTransition')
afterEach(() => {
  vi.unstubAllGlobals()
  delete root.dataset.motion
  if (original) Object.defineProperty(document, 'startViewTransition', original)
  else Reflect.deleteProperty(document, 'startViewTransition')
})

describe('workspace motion', () => {
  it('follows system changes unless a local mode was selected', () => {
    applyMotion('system', true)
    expect(motionEnabled()).toBe(false)
    applyMotion(undefined, false)
    expect(motionEnabled()).toBe(true)
    applyMotion('full', true)
    expect(motionEnabled()).toBe(true)
    for (const mode of ['simple', 'off'] as const) {
      applyMotion(mode, false)
      expect(motionEnabled()).toBe(false)
      expect(root.dataset.motion).toBe(mode)
    }
  })

  it('keeps theme switching available if snapshots fail or motion is reduced', () => {
    const start = vi.fn(() => { throw new Error('no snapshot') })
    vi.stubGlobal('CSS', { registerProperty: vi.fn() })
    Object.defineProperty(document, 'startViewTransition', { configurable:true, value:start })
    const apply = vi.fn()
    for (const mode of ['full','off','simple'] as const) {
      applyMotion(mode, false)
      revealTheme(new MouseEvent('click'), apply)
    }
    expect(start).toHaveBeenCalledTimes(1)
    expect(apply).toHaveBeenCalledTimes(3)
    expect(root.classList.contains('theme-wave')).toBe(false)
  })

  it('expands from the pointer to the far corner and restarts at the latest pointer on a rapid change', async () => {
    const skip = vi.fn()
    const pending: (() => void)[] = []
    vi.stubGlobal('CSS', { registerProperty: vi.fn() })
    Object.defineProperty(document, 'startViewTransition', { configurable:true, value:(apply: () => void) => {
      apply()
      return { ready:Promise.resolve(), skipTransition:skip, finished:new Promise<void>(resolve => pending.push(resolve)) }
    } })
    applyMotion('full', false)
    const apply = vi.fn()
    for (const x of [50, 160]) revealTheme(new MouseEvent('click', { detail:1, clientX:x, clientY:30 }), apply)
    expect(skip).toHaveBeenCalledTimes(1)
    expect(pending).toHaveLength(2)
    pending[0]()
    await Promise.resolve()
    expect(root.classList.contains('theme-live')).toBe(true)
    expect(root.style.getPropertyValue('--wave-origin')).toBe('160px 30px')
    expect(parseInt(root.style.getPropertyValue('--wave-radius'))).toBeGreaterThan(Math.hypot(innerWidth-160, innerHeight-30))
    pending[1]()
    await Promise.resolve()
    expect(root.classList.contains('theme-wave')).toBe(false)
    expect(root.style.getPropertyValue('--wave-origin')).toBe('')
    expect(apply).toHaveBeenCalledTimes(2)
  })
})
