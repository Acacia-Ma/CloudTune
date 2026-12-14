import { beforeEach, describe, expect, it } from 'vitest'
import { loadPreferences, savePreferences } from './preferences'

beforeEach(() => localStorage.clear())

describe('preferences storage', () => {
  it('merges legacy settings with defaults and preserves saved values', () => {
    localStorage.setItem('ct_settings', JSON.stringify({ theme: 'dark', metaFields: ['name'] }))

    expect(loadPreferences()).toEqual(expect.objectContaining({
      theme: 'dark',
      metaFields: ['name'],
      color: '',
      quality: 'standard',
      metadata: true,
      filename: 'server',
      zipPack: false,
      batchMeta: true,
      batchZip: true,
      lyricFormat: 'lrc',
      lyricTwoLine: true,
      ktvPalette: 'sea',
      ktvColor: '',
      smtc: true,
      debug: false,
      apiBase: '',
    }))
  })

  it('saves the typed preferences under the original storage key', () => {
    const value = loadPreferences()
    savePreferences({ ...value, theme: 'dark' })
    expect(JSON.parse(localStorage.getItem('ct_settings') || '{}')).toEqual({ ...value, theme: 'dark' })
  })

  it('keeps the saved accent color for existing profiles', () => {
    localStorage.setItem('ct_settings', JSON.stringify({ theme: 'dark', color: '#c65d47' }))

    expect(loadPreferences()).toMatchObject({ theme: 'dark', color: '#c65d47' })
  })

  it('uses standard quality when no saved quality preference exists', () => {
    expect(loadPreferences().quality).toBe('standard')
  })
})
