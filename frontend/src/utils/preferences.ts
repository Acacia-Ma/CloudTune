import type { Preferences } from '../types/music'

const STORAGE_KEY = 'ct_settings'

export const DEFAULT_PREFERENCES: Preferences = {
  theme: 'light',
  motion: 'system',
  color: '',
  quality: 'standard',
  metadata: true,
  filename: 'server',
  metaFields: ['name', 'artist', 'album', 'cover', 'lyric', 'date'],
  zipPack: false,
  batchMeta: true,
  batchZip: true,
  lyricFormat: 'lrc',
  lyricTwoLine: true,
  ktvPalette: 'sea',
  ktvColor: '',
  ktvEndColor: '#62edac',
  continuation: 'artist',
  autoFallback: true,
  autoSkip: true,
  extendRadio: true,
  prefetchNext: true,
  backdrop: 'flow',
  smtc: true,
  debug: false,
  apiBase: '',
}

export function loadPreferences(): Preferences {
  const defaults = { ...DEFAULT_PREFERENCES, metaFields: [...DEFAULT_PREFERENCES.metaFields] }
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    return saved ? { ...defaults, ...JSON.parse(saved) } : defaults
  } catch {
    return defaults
  }
}

export function savePreferences(value: Preferences): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(value))
}
