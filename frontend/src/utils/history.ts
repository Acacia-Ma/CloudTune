import type { SongDetails } from '../types/music'
import { getQualityName } from './quality'

const STORAGE_KEY = 'ct_history'
const HISTORY_LIMIT = 8

export interface TrackHistoryEntry {
  id: string
  name: string
  artist: string
  level: string
}

function isHistoryEntry(value: unknown): value is TrackHistoryEntry {
  if (!value || typeof value !== 'object') return false
  const entry = value as Partial<TrackHistoryEntry>
  return typeof entry.id === 'string'
    && typeof entry.name === 'string'
    && typeof entry.artist === 'string'
    && typeof entry.level === 'string'
}

export function loadHistory(key = STORAGE_KEY): TrackHistoryEntry[] {
  try {
    const saved = localStorage.getItem(key)
    if (!saved) return []
    const value: unknown = JSON.parse(saved)
    return Array.isArray(value) ? value.filter(isHistoryEntry).slice(0, HISTORY_LIMIT) : []
  } catch {
    return []
  }
}

export function saveHistory(entries: TrackHistoryEntry[], key = STORAGE_KEY): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(entries.filter(isHistoryEntry).slice(0, HISTORY_LIMIT)))
    return true
  } catch {
    return false
  }
}

export function addHistoryEntry(entries: TrackHistoryEntry[], song: Pick<SongDetails, 'id' | 'name' | 'ar_name' | 'level'>): TrackHistoryEntry[] {
  const id = String(song.id)
  return [
    {
      id,
      name: song.name,
      artist: song.ar_name,
      level: getQualityName(song.level),
    },
    ...entries.filter((entry) => entry.id !== id),
  ].slice(0, HISTORY_LIMIT)
}

export function clearHistory(key = STORAGE_KEY): void {
  try {
    localStorage.removeItem(key)
  } catch {
    // Local history must not prevent page startup.
  }
}
