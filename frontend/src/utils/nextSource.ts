import type { SongDetails } from '../types/music'
import { parseSong } from '../api/music'

// One short-lived metadata request, never an audio fetch or a persisted URL.
export function createNextSource() {
  let slot: { key: string; at: number; request: Promise<SongDetails | undefined>; controller: AbortController } | undefined
  function clear() {
    slot?.controller.abort()
    slot = undefined
  }
  function warm(key: string, id: string, quality: string) {
    if (slot?.key === key) return
    clear()
    const controller = new AbortController()
    const request = parseSong(id, quality, controller.signal).catch(() => undefined)
    slot = { key, at: Date.now(), request, controller }
  }
  function take(key: string) {
    if (!slot || slot.key !== key || Date.now() - slot.at > 60000) {
      clear()
      return
    }
    const { request } = slot
    slot = undefined
    return request
  }
  return { warm, take, clear }
}
