// @vitest-environment node
import { describe, expect, it } from 'vitest'
import config from '../vite.config'

describe('Vite Windows path resolution', () => {
  it('preserves symlinks to avoid spawning net use during dependency resolution', () => {
    expect(config).toMatchObject({ resolve: { preserveSymlinks: true } })
  })

  it('proxies API endpoints with query parameters such as playlist IDs', () => {
    const apiProxyPattern = Object.keys(config.server?.proxy || {})
      .map((pattern) => new RegExp(pattern))
      .find((pattern) => pattern.test('/playlist?id=991319590'))

    expect(apiProxyPattern).toBeDefined()
    expect(apiProxyPattern?.test('/toplist')).toBe(true)
    expect(apiProxyPattern?.test('/Search')).toBe(false)
  })
})
