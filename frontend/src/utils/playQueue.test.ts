import { expect, it } from 'vitest'
import { editTracks, smartTracks, reconcileOrder, nextPlayable } from './playQueue'

const a = { id: 1, name: '程艾影' }
const b = { id: 2, name: '成都' }
const c = { id: 3, name: '南方姑娘' }

it('skips duplicate ids and common variants while keeping the artist ranking', () => {
  expect(smartTracks(a, [{ id: 4, name: '程艾影（Live）' }, b, a, b, c])).toMatchObject([a, b, c])
  expect(smartTracks(a, [])).toEqual([a])
})

it('edits playback order without mutating the album or removing the current song', () => {
  const original = [a, b, c]
  const next = editTracks(original, b.id, { action: 'next', track: a })
  expect(next).toMatchObject([b, a, c])
  expect(original).toMatchObject([a, b, c])
  expect(editTracks(next, b.id, { action: 'remove', track: b })).toBe(next)
  expect(editTracks(next, b.id, { action: 'up', track: c })).toMatchObject([b, c, a])
  const rest = editTracks(next, b.id, { action: 'remove', track: a })
  expect(editTracks(rest, b.id, { action: 'append', track: a })).toMatchObject([b, c, a])
  expect(editTracks(rest, b.id, { action: 'clear' })).toEqual([b])
})

it('puts explicit requests before artist hits and supports drag to a final index', () => {
  const d = { id: 4, name: '鼓楼' }
  const hits = smartTracks(a, [b, c])
  const manual = editTracks(hits, a.id, { action: 'append', track: d })
  expect(manual.map(t => t.id)).toEqual([1, 4, 2, 3])
  const next = editTracks(manual, a.id, { action: 'next', track: c })
  expect(next.map(t => t.id)).toEqual([1, 3, 4, 2])
  expect(editTracks(next, a.id, { action: 'move', track: b, to: 1 }).map(t => t.id)).toEqual([1, 2, 3, 4])
})

it('reconciles an edited shuffle against the original album and late additions', () => {
  const d = { id: 4, name: '鼓楼' }
  expect(reconcileOrder([a,c,d], [c,b,a])).toEqual([1,0,2])
  expect(reconcileOrder([a,b,c], [c,a,b])).toEqual([2,0,1])
})

it('skips failed tracks, wrapping only in list repeat mode', () => {
  const failed = { ...b, failed: true }
  expect(nextPlayable([a,failed,c], a.id, false)).toBe(c)
  expect(nextPlayable([a,failed,c], c.id, false)).toBeUndefined()
  expect(nextPlayable([a,failed,c], c.id, true)).toBe(a)
  expect(nextPlayable([a,failed], a.id, true)).toBeUndefined()
  expect(editTracks([a,failed,c], a.id, {action:'failed'})).toEqual([a,c])
  expect(editTracks([a,failed,c], b.id, {action:'past'})).toEqual([failed,c])
})

it('keeps the current track and visible order when editing a selection', () => {
  const ids = ['3','1','2']
  const tracks = [a,b,c]
  expect(editTracks(tracks, 2, { action:'batchRemove', ids })).toEqual([b])
  expect(editTracks(tracks, 2, { action:'batchNext', ids })).toMatchObject([b,{...a,origin:'next'},{...c,origin:'next'}])
  expect(tracks).toEqual([a,b,c])
})

it('moves selected songs in queue order, protecting the current song', () => {
  const tracks = [1,2,3,4,5].map(id => ({id,name:String(id),origin:'smart' as const}))
  const result = editTracks(tracks,1,{action:'moveMany',ids:['4','1','2'],to:5})
  expect(result.map(t => t.id)).toEqual([1,3,5,2,4])
  expect(result.slice(-2).every(t => t.origin === 'manual')).toBe(true)
  expect(tracks[1].origin).toBe('smart')
})
