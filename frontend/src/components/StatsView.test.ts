import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type { ServerStats } from '../types/music'
import StatsView from './StatsView.vue'

const stats: ServerStats = {
  total: 12,
  errors: 0,
  success_rate: 100,
  avg_ms: 25,
  endpoint_count: 1,
  max_count: 6,
  started_at: '2026-10-29 12:00:00',
  uptime: '1分钟',
  timeline: [{ m: '12:00', c: 2 }, { m: '12:01', c: 0 }],
  recent: [{ t: '12:00:01', method: 'POST', path: '/search', name: '搜索', status: 200, ms: 25 }],
  endpoints: [{ path: '/search', name: '搜索', count: 6, share: 0.5, avg_ms: 25, errors: 0, last: '12:00:01' }],
}

describe('StatsView', () => {
  it('renders the original service totals and start metadata', () => {
    const wrapper = mount(StatsView, { props: { stats, loading: false, localStats: { total: 3, endpoints: { '/search': 3 } } } })

    expect(wrapper.text()).toContain('12')
    expect(wrapper.text()).toContain('100%')
    expect(wrapper.text()).toContain('25 ms')
    expect(wrapper.text()).toContain('服务启动于 2026-10-29 12:00:00')
    expect(wrapper.text()).toContain('本浏览器本地请求计数：3 次')
  })

  it('renders each minute bucket and keeps zero traffic visible', () => {
    const wrapper = mount(StatsView, { props: { stats, loading: false, localStats: { total: 0, endpoints: {} } } })
    const bars = wrapper.findAll('.timeline-bar')

    expect(bars).toHaveLength(2)
    expect(bars[0].attributes('aria-label')).toBe('12:00：2 次请求')
    expect(bars[1].classes()).toContain('zero')
    expect(bars[1].attributes('aria-label')).toBe('12:01：0 次请求')
  })

  it('shows endpoint rank, share, activity, duration, errors, and accessible copy action', () => {
    const wrapper = mount(StatsView, { props: { stats, loading: false, localStats: { total: 0, endpoints: {} } } })
    const endpoint = wrapper.get('.endpoint-row')

    expect(endpoint.text()).toContain('#1')
    expect(endpoint.text()).toContain('50.0%')
    expect(endpoint.text()).toContain('最近活动：12:00:01')
    expect(endpoint.text()).toContain('平均耗时 25 ms')
    expect(endpoint.text()).toContain('错误 0 次')
    const address = endpoint.get('.endpoint-address')
    expect(address.get('code').text()).toBe('/search')
    expect(address.get('button').attributes('aria-label')).toBe('复制端点 /search')
    expect(endpoint.get('.endpoint-progress').attributes('aria-valuenow')).toBe('50')
    expect((endpoint.get('.endpoint-progress span').element as HTMLElement).style.width).toBe('50%')
  })

  it('renders recent request method, endpoint, status, and duration', () => {
    const wrapper = mount(StatsView, { props: { stats, loading: false, localStats: { total: 0, endpoints: {} } } })

    expect(wrapper.get('.recent-row').text()).toContain('POST')
    expect(wrapper.get('.recent-row').text()).toContain('搜索')
    expect(wrapper.get('.recent-row').text()).toContain('/search')
    expect(wrapper.get('.recent-row').text()).toContain('200')
    expect(wrapper.get('.recent-row').text()).toContain('25 ms')
  })

  it('shows empty states for endpoint and recent request data', () => {
    const emptyStats = { ...stats, endpoints: [], recent: [], timeline: [] }
    const wrapper = mount(StatsView, { props: { stats: emptyStats, loading: false, localStats: { total: 0, endpoints: {} } } })

    expect(wrapper.text()).toContain('暂无请求记录，去解析一首歌试试吧')
    expect(wrapper.text()).toContain('暂无请求流水，去解析一首歌试试吧')
    expect(wrapper.findAll('.timeline-bar')).toHaveLength(0)
  })

  it('reveals the raw stats payload on demand', async () => {
    const wrapper = mount(StatsView, { props: { stats, loading: false, localStats: { total: 0, endpoints: {} } } })

    expect(wrapper.find('pre.raw-response').exists()).toBe(false)
    await wrapper.get('[aria-label="切换原始响应"]').trigger('click')
    expect(wrapper.get('pre.raw-response').text()).toContain('"total": 12')
    expect(wrapper.get('[aria-label="切换原始响应"]').attributes('aria-expanded')).toBe('true')
  })

  it('supports refresh, local clear, and copy without exposing a server reset button', async () => {
    const wrapper = mount(StatsView, { props: { stats, loading: false, localStats: { total: 0, endpoints: {} } } })

    await wrapper.get('[aria-label="刷新统计"]').trigger('click')
    expect(wrapper.find('[aria-label="重置服务端统计"]').exists()).toBe(false)
    await wrapper.get('[aria-label="清除本地统计"]').trigger('click')
    await wrapper.get('[aria-label="复制端点 /search"]').trigger('click')

    expect(wrapper.emitted('refresh')).toHaveLength(1)
    expect(wrapper.emitted('clearLocal')).toHaveLength(1)
    expect(wrapper.emitted('copyEndpoint')).toEqual([['/search']])
  })

  it('exposes loading and retryable error states', async () => {
    const wrapper = mount(StatsView, { props: { stats: null, loading: true, localStats: { total: 0, endpoints: {} }, error: '统计加载失败' } })

    expect(wrapper.text()).toContain('正在加载统计')
    expect(wrapper.text()).toContain('统计加载失败')
    await wrapper.get('[aria-label="重试统计加载"]').trigger('click')
    expect(wrapper.emitted('refresh')).toHaveLength(1)
  })
})
