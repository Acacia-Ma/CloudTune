export interface ApiEnvelope<T> {
  error_code?: string
  request_id?: string
  status: number
  success: boolean
  message: string
  data: T
}

export interface Track {
  id: number | string
  name: string
  artists?: string
  artist_string?: string
  album?: string
  picUrl?: string
  durationMs?: number
  origin?: 'manual' | 'next' | 'smart'
  failed?: boolean
  failure?: string
  downgraded?: boolean
  heard?: boolean
  fixedOrder?: boolean
}

export interface SavedModes {
  back?: string[]
  forward?: string[]
  shuffle: number[]
  loop: 'one' | 'off' | 'all'
}
export interface SongDetails {
  resume?: { position: number; duration: number; modes: SavedModes }
  playbackRecovery?: { position: number; revision: number; paused?: boolean }
  id: number | string
  name: string
  ar_name: string
  al_name: string
  pic: string
  level: string
  type?: string
  url: string
  size: string
  is_trial?: boolean
  trial_duration?: number | null
  lyric: string
  tlyric: string
  yrc: string
}

export interface CollectionDetails {
  name: string
  coverImgUrl?: string
  creator?: string
  artist?: string
  description?: string
  trackCount?: number
  tracks?: Track[]
  songs?: Track[]
}

export interface Chart {
  id: number | string
  name: string
  coverImgUrl: string
  updateFrequency?: string
  trackCount?: number
}

export interface ResultCollection {
  title: string
  subtitle?: string
  cover?: string
  description?: string
  tracks: Track[]
}

export interface Preferences {
  motion?: import('../utils/motion').Motion
  theme: 'light' | 'dark' | 'system' | string
  color: string
  quality: string
  metadata: boolean
  filename: 'server' | 'name' | 'artist-name' | 'name-artist' | string
  metaFields: string[]
  zipPack: boolean
  batchMeta: boolean
  batchZip: boolean
  lyricFormat: 'lrc' | 'srt'
  lyricTwoLine: boolean
  ktvPalette: string
  ktvColor: string
  ktvEndColor: string
  continuation?: 'artist' | 'results' | 'off'
  autoFallback?: boolean
  autoSkip?: boolean
  extendRadio?: boolean
  prefetchNext?: boolean
  focusLyrics?: boolean
  backdrop?: 'flow' | 'cover' | 'theme' | 'plain'
  smtc: boolean
  debug: boolean
  apiBase: string
}

export interface LocalStats {
  total: number
  endpoints: Record<string, number>
}

export interface ServerStats {
  total: number
  errors: number
  success_rate: number
  avg_ms: number
  endpoint_count: number
  max_count: number
  started_at: string
  uptime: string
  timeline: Array<{ m: string; c: number }>
  recent: Array<{ t: string; method: string; path: string; name: string; status: number; ms: number }>
  endpoints: Array<{ path: string; name: string; count: number; share: number; avg_ms: number; errors: number; last: string | null }>
}
