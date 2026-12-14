import type { SavedModes, SongDetails, Track } from '../types/music'

export interface Snapshot extends SavedModes {
  position: number
  duration: number
}

function metadata(t: Track): Track {
  // Persist only display metadata. Audio URLs are temporary.
  const { id, name, artists, artist_string, album, picUrl, durationMs, origin, fixedOrder, heard } = t
  return { id, name, artists, artist_string, album, picUrl, durationMs, origin, fixedOrder, heard }
}

export function savePlayback(key: string, session: {
  song: SongDetails; results?:Track[]; strategy?: "artist" | "off" | "results"; source: string; queue: Track[]; preferred?: string; radioArtist?: string
}, state: Snapshot, privateTab = false) {
  try {
    const storage = privateTab ? sessionStorage : localStorage
    storage.setItem(key, JSON.stringify({
      id: session.song.id, results:session.strategy ? session.results?.map(metadata) : undefined, strategy: session.strategy, queue: session.queue.map(metadata), source: session.source, radioArtist: session.radioArtist,
      level: session.preferred || session.song.level, ...state,
    }))
  } catch { /* Full or disabled storage must not interrupt playback. */ }
}

export function readPlayback(key: string, privateTab = false) {
  try {
    const value = JSON.parse((privateTab ? sessionStorage : localStorage).getItem(key) || 'null')
    if (!Array.isArray(value?.queue) || !value.queue.every((t: Track) => t && /^\d+$/.test(String(t.id)) && typeof t.name === 'string')) return
    const queue: Track[] = value.queue.map(metadata)
    const track = queue.find(t => String(t.id) === String(value.id))
    if (!track) return
    const { shuffle, loop, position, duration } = value
    const ids = new Set(queue.map(t => String(t.id)))
    const history = (list:unknown) => Array.isArray(list) ? list.slice(-200).filter(id => ids.has(id)) : []
    const modes: SavedModes = {
      back: history(value.back), forward: history(value.forward),
      shuffle: Array.isArray(shuffle) && shuffle.length === queue.length && new Set(shuffle).size === queue.length
        && shuffle.every(i => Number.isInteger(i) && i >= 0 && i < queue.length) ? shuffle : [],
      loop: loop === 'one' || loop === 'all' ? loop : 'off',
    }
    const song: SongDetails = {
      id: track.id, name: track.name, ar_name: track.artists || track.artist_string || '',
      al_name: track.album || '', pic: track.picUrl || '', level: String(value.level || 'standard'),
      size: '', url: '', lyric: '', tlyric: '', yrc: '',
      resume: { modes, position: Number.isFinite(position) ? Math.max(position, 0) : 0,
        duration: Number.isFinite(duration) ? Math.max(duration, 0) : 0 },
    }
    const strategy = (['artist','off','results'] as const).find(mode => mode === value.strategy)
    const results = Array.isArray(value.results) && value.results.every((t:Track) => t && /^d+$/.test(String(t.id)) && typeof t.name === 'string')
      ? value.results.map(metadata) as Track[] : undefined
    return { song, queue, strategy, results, radioArtist: typeof value.radioArtist === 'string' ? value.radioArtist : undefined, source: String(value.source || '上次播放'), preferred: song.level }
  } catch { return }
}

// Old snapshots only stored durations for tracks that had played.
export async function fillSavedDurations(queue: Track[], signal: AbortSignal) {
  const ids = [...new Set(queue.filter(t => !t.durationMs).map(t => Number(t.id))
    .filter(id => Number.isSafeInteger(id) && id > 0))]
  for (let i = 0; i < ids.length && !signal.aborted; i += 100) {
    const response = await fetch('/access/queue-durations', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: ids.slice(i, i + 100) }), signal,
    })
    if (!response.ok) return
    const { data } = await response.json()
    if (!data || signal.aborted) return
    for (const track of queue) {
      const ms = data[track.id]
      if (!track.durationMs && Number.isSafeInteger(ms) && ms > 0) track.durationMs = ms
    }
  }
}
