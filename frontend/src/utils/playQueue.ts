import type { SongDetails, Track } from '../types/music'

export type QueueAction = 'append' | 'next' | 'up' | 'down' | 'remove'
export type QueueEdit = { action:'moveMany'; ids:string[]; to:number } | { action: 'batchRemove' | 'batchNext'; ids: string[] } | { action: QueueAction; track: Track } | { action: 'clear' | 'past' | 'failed' } | { action: 'move'; track: Track; to: number }

export function asTrack(song: SongDetails): Track {
  return { id: song.id, name: song.name, artists: song.ar_name, album: song.al_name, picUrl: song.pic }
}

export function titleKey(name: string) {
  return name.normalize('NFKC').toLowerCase()
    .replace(/(?:\s*(?:\([^)]*(?:live|remix|伴奏|现场|翻唱|版|纯音乐|cover)[^)]*\)|[-–—]\s*(?:live|remix|伴奏|现场版|翻唱版)))+$/i, '')
    .replace(/\s+/g, '')
}

export function smartTracks(first: Track, hits: Track[], limit = 30) {
  const ids = new Set([String(first.id)])
  const names = new Set([titleKey(first.name)])
  const tracks = [first]
  for (const track of hits) {
    const id = String(track.id)
    const key = titleKey(track.name || '')
    if (!key || !track.id || ids.has(id) || names.has(key)) continue
    ids.add(id)
    names.add(key)
    tracks.push({ ...track, origin: 'smart' })
    if (tracks.length === limit) break
  }
  return tracks
}

export function editTracks(queue: Track[], id: Track['id'], edit: QueueEdit): Track[] {
  const find = (t: Track) => String(t.id) === String(id)
  const current = queue.find(find)
  if (!current) return queue
  if (edit.action === 'clear') return [current]
  if (edit.action === 'past') return queue.slice(queue.findIndex(find))
  if (edit.action === 'failed') return queue.filter(t => find(t) || !t.failed)
  if ('ids' in edit) {
    const ids = new Set(edit.ids)
    const selected = (t: Track) => !find(t) && ids.has(String(t.id))
    const picked = queue.filter(selected)
    if (!picked.length) return queue
    const rest = queue.filter(t => !selected(t))
    if (edit.action === 'moveMany') {
      const at = queue.slice(0, edit.to).filter(t => !selected(t)).length
      rest.splice(at,0,...picked.map(t => t.origin === 'smart' ? {...t,origin:'manual' as const} : t))
      if (rest.every((t,i) => t.id === queue[i].id)) return queue
    }
    if (edit.action === 'batchNext') {
      rest.splice(rest.findIndex(find) + 1, 0, ...picked.map(t => ({ ...t, origin: 'next' as const })))
    }
    return rest
  }
  if (!('track' in edit)) return queue
  const { action, track } = edit
  const i = queue.findIndex(t => String(t.id) === String(track.id))
  if (action === 'append') {
    if ((i >= 0 && queue[i].origin !== 'smart') || find(track)) return queue
    const rest = queue.filter((_, index) => index !== i)
    const position = rest.findIndex(find)
    const hasRadio = queue.some(t => t.origin === 'smart')
    const at = rest.findIndex((item, index) => index > position && item.origin !== 'manual' && item.origin !== 'next' && hasRadio)
    rest.splice(at < 0 ? rest.length : at, 0, { ...track, origin: 'manual' })
    return rest
  }
  const result = queue.slice()
  if (action === 'next') {
    if (find(track)) return queue
    if (i >= 0) result.splice(i, 1)
    result.splice(result.findIndex(find) + 1, 0, { ...track, origin: 'next' })
  } else if (i < 0) return queue
  else if (action === 'remove') {
    if (find(track)) return queue
    result.splice(i, 1)
  } else {
    const to = edit.action === 'move' ? edit.to : action === 'up' ? i - 1 : i + 1
    if (to < 0 || to >= result.length) return queue
    const [moved] = result.splice(i, 1)
    result.splice(to, 0, moved.origin === 'smart' && !find(moved) ? { ...moved, origin: 'manual' } : moved)
  }
  return result
}

// Keep the user's original sequence separate from the displayed shuffle order.
export function reconcileOrder(base: Track[], visible: Track[]) {
  const indices = new Map(base.map((t, i) => [String(t.id), i]))
  const result = new Set<number>()
  for (const track of visible) {
    const index = indices.get(String(track.id))
    if (index !== undefined) result.add(index)
  }
  base.forEach((_, i) => result.add(i))
  return [...result]
}

export function nextPlayable(queue: Track[], id: Track['id'], wrap: boolean) {
  const index = queue.findIndex(t => String(t.id) === String(id))
  if (index < 0) return
  const remaining = wrap ? queue.length - 1 : queue.length - index - 1
  for (let i = 1; i <= remaining; i++) {
    const candidate = queue[(index + i) % queue.length]
    if (!candidate.failed) return candidate
  }
}
