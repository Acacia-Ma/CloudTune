import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type { Track } from '../types/music'
import TrackList from './TrackList.vue'

const tracks: Track[] = [
  { id: 7, name: 'Blue Bird', artists: 'Ikimono-gakari', album: 'My song' },
  { id: 8, name: 'Another Song', artists: 'Artist' },
]

describe('TrackList', () => {
  it('marks queued and unavailable rows and appends only the inverted selection', async () => {
    const wrapper=mount(TrackList,{props:{tracks,queued:[tracks[0]],previewFailure:'8',title:'搜索',compactSearch:true,previewQuality:'standard'}})
    expect(wrapper.get('.queued').attributes('title')).toContain('第 1 首')
    expect(wrapper.find('[title="播放失败，点击重试"]').exists()).toBe(true)
    await wrapper.get('.batch-download-button').trigger('click')
    await wrapper.findAll('.track-choice')[0].setValue(true)
    const buttons=wrapper.get('.selection-bar').findAll('button')
    await buttons.find(b=>b.text().replace(/\s/g,'')==='反选')!.trigger('click')
    await buttons.find(b=>b.text()==='加入队列')!.trigger('click')
    expect(wrapper.emitted('appendAll')?.[0]).toEqual([[tracks[1]]])
    wrapper.unmount()
  })

  it('filters desktop tracks before playback and batch selection', async () => {
    const wrapper = mount(TrackList, { props: {
      tracks: [...tracks, {...tracks[1],id:9}, {id:10,name:'Bird (Live)'}],
      title:'搜索', previewQuality:'standard', compactSearch:true,
    } })
    await wrapper.get('.filters select').setValue('Artist')
    await wrapper.get('.filters input').setValue(true)
    expect(wrapper.findAll('.track-row')).toHaveLength(1)
    await wrapper.get('.play-filtered').trigger('click')
    expect(wrapper.emitted('playFiltered')?.[0]).toEqual([[tracks[1]]])
    await wrapper.get('.batch-download-button').trigger('click')
    await wrapper.get('.selection-bar input').setValue(true)
    await wrapper.get('.download-selected').trigger('click')
    expect(wrapper.emitted('downloadAll')?.[0]).toEqual([[tracks[1]]])
    wrapper.unmount()
  })

  it('separates collection playback, append and preview actions', async () => {
    const wrapper = mount(TrackList, { props: { tracks, title:'专辑', collection:true, previewQuality:'standard' } })
    await wrapper.get('.all-songs').trigger('click')
    await wrapper.get('.collection-heading').findAll('button').find(b=>b.text().includes('加入队列'))!.trigger('click')
    await wrapper.get('.preview-track').trigger('click')
    expect(wrapper.emitted('playAll')).toHaveLength(1)
    expect(wrapper.emitted('appendAll')).toHaveLength(1)
    expect(wrapper.emitted('preview')?.[0]).toEqual([tracks[0]])
    wrapper.unmount()
  })

  it('shows a cancellable loading ring on the requested track until playback starts', async () => {
    const wrapper = mount(TrackList, {
      props: { tracks, title: 'Search', previewQuality: 'standard', previewId: 7, previewState: 'loading' },
    })
    expect(wrapper.findAll('.preview-loader')).toHaveLength(1)
    expect(wrapper.get('.preview-status').text()).toBe('加载中')
    await wrapper.get('.preview-track[aria-busy=true]').trigger('click')
    expect(wrapper.emitted('preview')?.[0]).toEqual([tracks[0]])
    await wrapper.setProps({ previewState: 'playing' })
    expect(wrapper.find('.preview-loader').exists()).toBe(false)
    expect(wrapper.get('.preview-status').text()).toBe('试听中')
    wrapper.unmount()
  })

  it('shows collection cover, title, description, subtitle, and track count', () => {
    const wrapper = mount(TrackList, {
      props: {
        title: 'Playlist title',
        subtitle: 'By curator',
        cover: 'https://example.test/cover.jpg',
        description: 'A short description',
        tracks,
      },
    })

    expect(wrapper.get('.collection-heading img').attributes('src')).toBe('https://example.test/cover.jpg')
    expect(wrapper.text()).toContain('Playlist title')
    expect(wrapper.text()).toContain('By curator')
    expect(wrapper.text()).toContain('A short description')
    expect(wrapper.text()).toContain('2 首歌曲')
  })

  it('shows a fallback cover when no collection cover is provided', () => {
    const wrapper = mount(TrackList, { props: { title: 'Results', tracks: [] } })
    expect(wrapper.find('.collection-heading .ant-avatar').exists()).toBe(true)
  })

  it('distinguishes the actual search result count from the request cap', () => {
    const wrapper = mount(TrackList, { props: { title: '搜索结果', tracks, searchLimit: 30 } })

    expect(wrapper.text()).toContain('已返回 2 首 · 最多请求 30 首')
    expect(wrapper.text()).not.toContain('30 首歌曲')
  })

  it('uses theme text colors and replaces invalid upstream placeholders', () => {
    const wrapper = mount(TrackList, {
      props: {
        title: 'Charts',
        tracks: [{ id: 9, name: 'Undefined', artists: 'PerVade', album: 'undefined' }],
      },
    })

    expect(wrapper.get('.track-title').attributes('style')).toContain('var(--text-strong)')
    expect(wrapper.get('.track-description').attributes('style')).toContain('var(--text-2)')
    expect(wrapper.text()).toContain('未知歌曲')
    expect(wrapper.text()).not.toMatch(/undefined/i)
  })

  it('emits the selected, downloaded, and full track list actions', async () => {
    const wrapper = mount(TrackList, { props: { title: 'Results', tracks } })
    await wrapper.find('button[aria-label="查看歌曲详情"]').trigger('click')
    await wrapper.find('button[aria-label="下载音频：Blue Bird"]').trigger('click')
    await wrapper.find('.batch-download-button').trigger('click')

    expect(wrapper.emitted('downloadAll')).toBeUndefined()
    await wrapper.get('.track-choice').setValue(true)
    await wrapper.get('.download-selected').trigger('click')
    expect(wrapper.emitted('select')).toEqual([[tracks[0]]])
    expect(wrapper.emitted('download')).toEqual([[tracks[0]]])
    expect(wrapper.emitted('downloadAll')).toEqual([[[tracks[0]]]])
  })
})

it('retains only unpacked selections and previews the ZIP count limit', async () => {
  const many = Array.from({ length: 32 }, (_, id) => ({ id, name: String(id) }))
  const wrapper = mount(TrackList, { props: { tracks: many, title: '列表', zip: true } })
  await wrapper.get('.batch-download-button').trigger('click')
  await wrapper.get('.selection-bar input').setValue(true)
  expect(wrapper.get('.download-selected').text()).toContain('30 首')
  expect(wrapper.get('.batch-limit').text()).toContain('已选 32 首')
  await wrapper.setProps({ packedTracks: many.slice(0, 29) })
  expect(wrapper.get('.download-selected').text()).toContain('继续下载剩余 3 首')
  await wrapper.get('.download-selected').trigger('click')
  expect(wrapper.emitted('downloadAll')).toEqual([[many.slice(29)]])
})
