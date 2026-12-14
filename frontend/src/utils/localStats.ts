import type { LocalStats } from '../types/music'

const STORAGE_KEY = 'ct_stats'

function normalizeEndpoint(path: string): string {
  const endpoint = path.split('?')[0] || path
  const lowercase = endpoint.toLowerCase()
  return lowercase === '/song_v1' ? '/song' : lowercase
}

export function loadLocalStats(): LocalStats {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (!saved) return { total: 0, endpoints: {} }
    const value = JSON.parse(saved) as Partial<LocalStats>
    const endpoints = Object.entries(value.endpoints || {}).reduce<Record<string, number>>((normalized, [path, count]) => {
      if (typeof count === 'number') {
        const endpoint = normalizeEndpoint(path)
        normalized[endpoint] = (normalized[endpoint] || 0) + count
      }
      return normalized
    }, {})
    return {
      total: typeof value.total === 'number' ? value.total : 0,
      endpoints,
    }
  } catch {
    return { total: 0, endpoints: {} }
  }
}

export function recordLocalStat(path: string): LocalStats {
  const endpoint = normalizeEndpoint(path)
  const stats = loadLocalStats()
  stats.total += 1
  stats.endpoints[endpoint] = (stats.endpoints[endpoint] || 0) + 1
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stats))
  } catch {
    // Local telemetry must not prevent the API request that triggered it.
  }
  return stats
}

export function clearLocalStats(): void {
  localStorage.removeItem(STORAGE_KEY)
}
