import type { Preferences } from '../types/music'

export const themes = [
  { value: 'light', label: '云雾白' },
  { value: 'dark', label: '曜石黑' },
  { value: 'midnight', label: '午夜蓝' },
  { value: 'pine', label: '松石绿' },
  { value: 'cloud', label: '经典云红' },
  { value: 'vinyl', label: '黑胶绯红' },
] as const

export function palette(theme: string, dark: boolean) {
  if (theme === 'system') return dark ? 'dark' : 'light'
  return themes.find(item => item.value === theme)?.value ?? 'light'
}

export function isLightPalette(mode: string) {
  return mode === 'light' || mode === 'cloud'
}

export function oppositePalette(mode: string, lastDark: string) {
  if (mode === 'cloud') return 'vinyl'
  if (mode === 'vinyl') return 'cloud'
  return isLightPalette(mode) ? lastDark : 'light'
}

export function applyAppearance(mode: string, color: Preferences['color']) {
  const root = document.documentElement
  root.dataset.palette = mode
  root.dataset.theme = isLightPalette(mode) ? 'light' : 'dark'
  const custom = /^#[a-f0-9]{6}$/i.test(color)
  root.toggleAttribute('data-custom-accent', custom)
  root.style.setProperty('--custom-accent', custom ? color : '')
  const bg = getComputedStyle(root).getPropertyValue('--bg').trim()
  if (bg) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg)
}
