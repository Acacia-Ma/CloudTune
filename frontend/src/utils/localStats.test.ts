import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearLocalStats, loadLocalStats, recordLocalStat } from './localStats'

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

describe('local request stats', () => {
  it('stores request totals using the path without its query string', () => {
    expect(recordLocalStat('/search?id=7')).toEqual({ total: 1, endpoints: { '/search': 1 } })
    expect(loadLocalStats()).toEqual({ total: 1, endpoints: { '/search': 1 } })
  })

  it('normalizes previously stored mixed-case endpoints into lowercase paths', () => {
    localStorage.setItem('ct_stats', JSON.stringify({
      total: 3,
      endpoints: { '/Search': 2, '/search': 1, '/Song_V1': 1 },
    }))

    expect(loadLocalStats()).toEqual({
      total: 3,
      endpoints: { '/search': 3, '/song': 1 },
    })
  })

  it('clears local request stats', () => {
    recordLocalStat('/search')
    clearLocalStats()
    expect(localStorage.getItem('ct_stats')).toBeNull()
    expect(loadLocalStats()).toEqual({ total: 0, endpoints: {} })
  })

  it('does not fail a request when local-stat persistence is unavailable', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage quota exceeded')
    })

    expect(() => recordLocalStat('/search')).not.toThrow()
  })
})
