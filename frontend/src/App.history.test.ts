import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App.vue'
import { parseSong, searchMusic } from './api/music'

vi.mock('./api/music', () => ({
  searchMusic: vi.fn(),
  parseSong: vi.fn(),
  parseCollection: vi.fn(),
  getArtist: vi.fn(),
  getArtistRadio: vi.fn().mockResolvedValue(null),
  getToplists: vi.fn(),
  downloadSong: vi.fn(),
}))

const parsedSong = (id: number, name: string, artist: string) => ({
  id,
  name,
  ar_name: artist,
  al_name: 'Album',
  pic: '',
  level: 'lossless',
  url: `https://audio.example/${id}.mp3`,
  size: '4 MB',
  lyric: '',
  tlyric: '',
  yrc: '',
})

beforeEach(() => localStorage.clear())
afterEach(() => vi.clearAllMocks())

describe('App song history', () => {
  it('records successful single parses and loads a recent-history chip as a single song', async () => {
    vi.mocked(parseSong).mockResolvedValue(parsedSong(7, 'Blue Bird', 'Ikimono-gakari'))

    const wrapper = mount(App, { props: { account: { username: "listener", admin: false, historyKey: "test-scope" } } })
    await wrapper.get('.query-input input').setValue('7')
    await wrapper.find('form').trigger('submit')

    expect(JSON.parse(localStorage.getItem('ct_history:test-scope') || '[]')).toEqual([
      { id: '7', name: 'Blue Bird', artist: 'Ikimono-gakari', level: '无损音质' },
    ])
    await wrapper.get('[data-history-id="7"]').trigger('click')
    expect(parseSong).toHaveBeenLastCalledWith('7', 'standard')
    expect(wrapper.find('.song-result').exists()).toBe(true)
  })

  it('records a song selected from a result list after parsing succeeds', async () => {
    vi.mocked(searchMusic).mockResolvedValue([
      { id: 9, name: 'Song Nine', artists: 'Artist Nine', album: 'Album', picUrl: '' },
    ])
    vi.mocked(parseSong).mockResolvedValue(parsedSong(9, 'Song Nine', 'Artist Nine'))

    const wrapper = mount(App, { props: { account: { username: "listener", admin: false, historyKey: "test-scope" } } })
    await wrapper.find('[data-mode="search"]').trigger('click')
    await wrapper.get('.query-input input').setValue('Song Nine')
    await wrapper.find('form').trigger('submit')
    await wrapper.find('button[aria-label="查看歌曲详情"]').trigger('click')

    expect(JSON.parse(localStorage.getItem('ct_history:test-scope') || '[]')).toEqual([
      { id: '9', name: 'Song Nine', artist: 'Artist Nine', level: '无损音质' },
    ])
  })
})

it('offers legacy history without displaying it until import and isolates the imported items', async () => {
  const entries = [{ id: '42', name: 'Old song', artist: 'Singer', level: '标准音质' }]
  localStorage.setItem('ct_history', JSON.stringify(entries))
  const first = mount(App, { props: { account: { username: 'first', admin: false, historyKey: 'first' } } })
  await first.get('[data-mode="search"]').trigger('click')
  expect(first.find('[data-history-id="42"]').exists()).toBe(false)
  await first.get('.history-import button').trigger('click')
  await first.get('[data-mode="search"]').trigger('click')
  expect(first.find('[data-history-id="42"]').exists()).toBe(true)
  first.unmount()
  const second = mount(App, { props: { account: { username: 'second', admin: false, historyKey: 'second' } } })
  await second.get('[data-mode="search"]').trigger('click')
  expect(second.find('[data-history-id="42"]').exists()).toBe(false)
  expect(second.find('.history-import').exists()).toBe(false)
  second.unmount()
})
