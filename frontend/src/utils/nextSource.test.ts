import { expect, it, vi } from 'vitest'
import { parseSong } from '../api/music'
import { createNextSource } from './nextSource'

vi.mock('../api/music', () => ({ parseSong: vi.fn(async (id: string) => ({ id })) }))
it('coalesces one lookup, cancels stale requests and consumes the result once', async () => {
  const cache = createNextSource()
  cache.warm('A', '1', 'standard')
  cache.warm('A', '1', 'standard')
  expect(parseSong).toHaveBeenCalledTimes(1)
  cache.warm('B', '2', 'standard')
  expect(vi.mocked(parseSong).mock.calls[0][2]?.aborted).toBe(true)
  expect(await cache.take('B')).toEqual({ id: '2' })
  expect(cache.take('B')).toBeUndefined()
  cache.warm('C', '3', 'standard')
  cache.clear()
  expect(cache.take('C')).toBeUndefined()
})
