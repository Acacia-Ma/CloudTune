import { DOMWrapper, mount, flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App.vue'
import { getServerStats } from './api/music'
import type { ServerStats } from './types/music'

vi.mock('./api/music', () => ({
  downloadSong: vi.fn(),
  downloadSongWithFilename: vi.fn(),
  getArtist: vi.fn(),
  getServerStats: vi.fn(),
  getToplists: vi.fn(),
  parseCollection: vi.fn(),
  parseSong: vi.fn(),
  searchMusic: vi.fn(),
}))

const stats: ServerStats = {
  total: 12,
  errors: 0,
  success_rate: 100,
  avg_ms: 25,
  endpoint_count: 1,
  max_count: 6,
  started_at: '2026-10-29 12:00:00',
  uptime: '1分钟',
  timeline: [],
  recent: [],
  endpoints: [],
}

afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
  localStorage.clear()
})

describe('App stats navigation', () => {
  it('guides users to the stats view when help starts from statistics', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    localStorage.setItem('ct_cookie_consent', 'necessary')
    localStorage.setItem('ct_tour_done', '1')
    vi.mocked(getServerStats).mockResolvedValue(stats)
    const wrapper = mount(App, { attachTo: document.body })
    const body = new DOMWrapper(document.body)

    await wrapper.get('[aria-label="偏好设置"]').trigger('click')
    await wrapper.findAll('button').find((button) => button.text().includes('查看统计'))?.trigger('click')
    await flushPromises()
    await wrapper.get('[aria-label="使用帮助"]').trigger('click')
    await body.get('[aria-label="下一步"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('.stats-view').classes()).toContain('tour-spotlight')
    wrapper.unmount()
  })

  it('loads immediately on entry, polls every 10 seconds only while open, then stops', async () => {
    vi.useFakeTimers()
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    localStorage.setItem('ct_cookie_consent', 'necessary')
    vi.mocked(getServerStats).mockResolvedValue(stats)
    const wrapper = mount(App)

    await wrapper.get('[aria-label="偏好设置"]').trigger('click')
    await wrapper.findAll('button').find((button) => button.text().includes('查看统计'))?.trigger('click')
    await flushPromises()
    expect(getServerStats).toHaveBeenCalledTimes(1)
    expect(wrapper.find('.stats-view').exists()).toBe(true)
    expect(wrapper.get('.stats-source time').text()).toMatch(/^\d{2}:\d{2}:\d{2}$/)

    await vi.advanceTimersByTimeAsync(10_000)
    await flushPromises()
    expect(getServerStats).toHaveBeenCalledTimes(2)

    await wrapper.get('[aria-label="返回设置"]').trigger('click')
    await vi.advanceTimersByTimeAsync(20_000)
    await flushPromises()
    expect(getServerStats).toHaveBeenCalledTimes(2)
  })

  it('clears browser stats independently of the server totals', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    localStorage.setItem('ct_cookie_consent', 'necessary')
    vi.mocked(getServerStats).mockResolvedValue(stats)
    localStorage.setItem('ct_stats', JSON.stringify({ total: 3, endpoints: { '/search': 3 } }))
    const wrapper = mount(App)

    await wrapper.get('[aria-label="偏好设置"]').trigger('click')
    await wrapper.findAll('button').find((button) => button.text().includes('查看统计'))?.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('本浏览器本地请求计数：3 次')

    await wrapper.get('[aria-label="清除本地统计"]').trigger('click')
    expect(localStorage.getItem('ct_stats')).toBeNull()
    expect(wrapper.text()).toContain('本浏览器本地请求计数：0 次')
    expect(wrapper.get('.stats-card-num').text()).toBe('12')
    expect(getServerStats).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it('shows a server error and retries the stats request', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    localStorage.setItem('ct_cookie_consent', 'necessary')
    vi.mocked(getServerStats)
      .mockRejectedValueOnce(new Error('统计服务不可用'))
      .mockResolvedValueOnce(stats)
    const wrapper = mount(App)

    await wrapper.get('[aria-label="偏好设置"]').trigger('click')
    await wrapper.findAll('button').find((button) => button.text().includes('查看统计'))?.trigger('click')
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toContain('统计服务不可用')

    await wrapper.get('[aria-label="重试统计加载"]').trigger('click')
    await flushPromises()
    expect(getServerStats).toHaveBeenCalledTimes(2)
    expect(wrapper.get('.stats-card-num').text()).toBe('12')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })
})
