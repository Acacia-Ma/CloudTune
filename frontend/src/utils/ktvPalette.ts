export const ktvPalettes = [
  { key: 'sea', label: '雾海青', start: 'var(--ktv-sea-start)', end: 'var(--ktv-sea-end)' },
  { key: 'aurora', label: '晴空蓝', start: 'var(--ktv-aurora-start)', end: 'var(--ktv-aurora-end)' },
  { key: 'sunset', label: '暖阳珊瑚', start: 'var(--ktv-sunset-start)', end: 'var(--ktv-sunset-end)' },
  { key: 'berry', label: '玫瑰莓果', start: 'var(--ktv-berry-start)', end: 'var(--ktv-berry-end)' },
  { key: 'crimson', label: '绯红落日', start: 'var(--ktv-crimson-start)', end: 'var(--ktv-crimson-end)' },
]

export function ktvColors(key: string, custom: string, endColor: string) {
  if (key === 'custom') return { start: custom || '#c65d47', end: endColor }
  return ktvPalettes.find(palette => palette.key === key) ?? ktvPalettes[0]
}
