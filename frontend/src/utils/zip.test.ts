import { describe, expect, it } from 'vitest'
import { createZip } from './zip'

describe('createZip', () => {
  it('creates a ZIP archive with UTF-8 entry names', async () => {
    const archive = createZip([
      { name: '歌名.flac', data: new TextEncoder().encode('audio bytes').buffer as ArrayBuffer },
    ])
    const bytes = new Uint8Array(await archive.arrayBuffer())

    expect(archive.type).toBe('application/zip')
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04])
    expect(new TextDecoder().decode(bytes)).toContain('歌名.flac')
    expect(Array.from(bytes.slice(-22, -18))).toEqual([0x50, 0x4b, 0x05, 0x06])
  })
})
