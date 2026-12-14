import { expect, it } from 'vitest'
import { applyAppearance, oppositePalette, palette } from './appearance'

it('pairs both reds without losing a custom accent or changing the system default', () => {
  const root = document.documentElement
  try {
    for (const [mode, tone, opposite] of [['cloud', 'light', 'vinyl'], ['vinyl', 'dark', 'cloud']]) {
      applyAppearance(palette(mode, false), '#ab1234')
      expect(root.dataset.theme).toBe(tone)
      expect(root.dataset.palette).toBe(mode)
      expect(root.style.getPropertyValue('--custom-accent')).toBe('#ab1234')
      expect(oppositePalette(mode, 'pine')).toBe(opposite)
    }
    applyAppearance('vinyl', '')
    expect(root.hasAttribute('data-custom-accent')).toBe(false)
    expect(palette('system', true)).toBe('dark')
    expect(palette('system', false)).toBe('light')
  } finally {
    applyAppearance('light', '')
  }
})
