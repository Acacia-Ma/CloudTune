import { beforeEach, describe, expect, it } from 'vitest'
import type { SongDetails } from '../types/music'
import { addHistoryEntry, loadHistory, saveHistory } from './history'

const song = (id: number): SongDetails => ({
  id,
  name: `Song ${id}`,
  ar_name: `Artist ${id}`,
  al_name: 'Album',
  pic: '',
  level: 'lossless',
  url: '',
  size: '',
  lyric: '',
  tlyric: '',
  yrc: '',
})

beforeEach(() => localStorage.clear())

describe('ct_history storage', () => {
  it('stores the original entry shape under ct_history', () => {
    const added = addHistoryEntry([], song(1))
    saveHistory(added)

    expect(JSON.parse(localStorage.getItem('ct_history') || '[]')).toEqual([
      { id: '1', name: 'Song 1', artist: 'Artist 1', level: '无损音质' },
    ])
    expect(loadHistory()).toEqual(added)
  })

  it('moves a duplicate ID to the front with the newest song details', () => {
    const previous = [
      { id: '2', name: 'B', artist: 'Y', level: '无损音质' },
      { id: '1', name: 'Old A', artist: 'Old X', level: '标准音质' },
    ]

    expect(addHistoryEntry(previous, song(1))).toEqual([
      { id: '1', name: 'Song 1', artist: 'Artist 1', level: '无损音质' },
      { id: '2', name: 'B', artist: 'Y', level: '无损音质' },
    ])
  })

  it('caps newest-first history at eight entries', () => {
    const entries = Array.from({ length: 8 }, (_, index) => ({
      id: String(index), name: `Song ${index}`, artist: 'Artist', level: '无损音质',
    }))

    expect(addHistoryEntry(entries, song(8)).map((entry) => entry.id)).toEqual([
      '8', '0', '1', '2', '3', '4', '5', '6',
    ])
  })

  it('uses the original quality name when the level is known and preserves unknown levels', () => {
    expect(addHistoryEntry([], { ...song(1), level: 'hires' })[0].level).toBe('Hi-Res音质')
    expect(addHistoryEntry([], { ...song(2), level: 'custom' })[0].level).toBe('custom')
  })

  it.each(['{', 'null', '42', '"wrong"'])('loads an empty list from invalid storage value %s', (value) => {
    localStorage.setItem('ct_history', value)
    expect(loadHistory()).toEqual([])
  })
})
