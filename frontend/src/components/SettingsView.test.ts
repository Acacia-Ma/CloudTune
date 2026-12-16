import { downloadPermission } from '../utils/downloadPermission'
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import SettingsView from './SettingsView.vue'
import { chooseQuality } from '../test/select'
import { DEFAULT_PREFERENCES } from '../utils/preferences'

describe('SettingsView', () => {
  it.each([false, true])('hides download preferences and history without access (phone=%s)', async phone => {
    const matchMedia = window.matchMedia
    window.matchMedia = query => ({ ...matchMedia(query), matches: phone && query.includes('max-width: 800px') })
    vi.stubGlobal('scrollTo', vi.fn())
    try {
      const wrapper = mount(SettingsView, {
        props: { preferences: { ...DEFAULT_PREFERENCES } },
        global: { provide: { [downloadPermission]: false } },
      })
      expect(wrapper.text()).not.toMatch(/下载|元数据|ZIP|文件命名/)
      if (phone) {
        const visit = (label: string) => wrapper.findAll('button').find(b => b.text().includes(label))!.trigger('click')
        await visit('本机数据')
        expect(wrapper.text()).not.toContain('下载记录')
        await visit('偏好设置')
        await visit('播放偏好')
      }
      expect(wrapper.find('.settings-quality').exists()).toBe(true)
      wrapper.unmount()
    } finally {
      window.matchMedia = matchMedia
      vi.unstubAllGlobals()
    }
  })

  it('shows the saved default quality and emits an update after selection', async () => {
    const wrapper = mount(SettingsView, {
      props: { preferences: { ...DEFAULT_PREFERENCES, quality: 'vivid' } },
      attachTo: document.body,
    })

    const field = wrapper.get('.settings-quality')
    const input = field.get<HTMLInputElement>('input[role="combobox"]')
    expect(input.element.labels?.[0]?.textContent).toBe('默认音质')
    expect(field.get('.ant-select-selection-item').text()).toBe('臻音全景声')
    await chooseQuality(field, '无损音质')
    expect(wrapper.emitted('update:preferences')?.[0]?.[0]).toMatchObject({ quality: 'lossless' })
    wrapper.unmount()
  })

  it('emits independent single and batch metadata preferences', async () => {
    const wrapper = mount(SettingsView, { props: { preferences: { ...DEFAULT_PREFERENCES } } })
    await wrapper.get('[aria-label="写入元数据"]').trigger('click')
    await wrapper.get('[aria-label="批量下载写入元数据"]').trigger('click')
    const updates = wrapper.emitted('update:preferences') || []
    expect(updates[0][0]).toMatchObject({ metadata: false })
    expect(updates[1][0]).toMatchObject({ batchMeta: false })
  })

  it('uses a themed Ant Design select for filename formatting', async () => {
    const wrapper = mount(SettingsView, {
      props: { preferences: { ...DEFAULT_PREFERENCES, filename: 'server' } },
      attachTo: document.body,
    })
    const field = wrapper.get('[aria-label="文件命名格式"]')
    expect(field.classes()).toContain('ant-select')
    await field.get('.ant-select-selector').trigger('mousedown', { button: 0 })
    await field.get('.ant-select-selector').trigger('click')
    const option = document.body.querySelector('.filename-menu [title="歌手 - 歌曲名"]') as HTMLElement
    expect(option).toBeTruthy()
    option.click()
    await wrapper.vm.$nextTick()
    expect(wrapper.emitted('update:preferences')?.[0]?.[0]).toMatchObject({ filename: 'artist-name' })
    wrapper.unmount()
  })

  it('previews the example filename for each naming format', async () => {
    const wrapper = mount(SettingsView, { props: { preferences: DEFAULT_PREFERENCES } })
    for (const [filename, expected] of Object.entries({
      server: '九万字 [lossless].flac', name: '九万字.flac',
      'artist-name': '黄诗扶 - 九万字.flac', 'name-artist': '九万字 - 黄诗扶.flac',
    })) {
      await wrapper.setProps({ preferences: { ...DEFAULT_PREFERENCES, filename } })
      expect(wrapper.get('.filename-preview code').text()).toBe(expected)
    }
  })

  it('disables fields only when both metadata options are off and preserves selections', async () => {
    const preferences = { ...DEFAULT_PREFERENCES, metaFields: ['name'] }
    const wrapper = mount(SettingsView, { props: { preferences } })
    for (const [metadata, batchMeta] of [[false, false], [false, true], [true, false], [true, true]]) {
      await wrapper.setProps({ preferences: { ...preferences, metadata, batchMeta } })
      const inputs = wrapper.findAll<HTMLInputElement>('.settings-field-row input[type=checkbox]')
      expect(inputs.length).toBe(6)
      expect(inputs.every(input => input.element.disabled === (!metadata && !batchMeta))).toBe(true)
      expect(inputs.filter(input => input.element.checked).map(input => input.element.value)).toEqual(['name'])
    }
  })

  it('emits stats and privacy navigation requests', async () => {
    const wrapper = mount(SettingsView, { props: { preferences: { ...DEFAULT_PREFERENCES } } })
    const buttons = wrapper.findAll('button')
    await buttons.find((button) => button.text().includes('查看统计'))?.trigger('click')
    await wrapper.findAll('button').find((button) => button.text().includes('管理 Cookie 偏好'))?.trigger('click')
    expect(wrapper.emitted('navigateStats')).toBeTruthy()
    expect(wrapper.emitted('openPrivacy')).toBeTruthy()
  })

  it('shows visible gradient samples for every KTV palette', () => {
    const wrapper = mount(SettingsView, { props: { preferences: { ...DEFAULT_PREFERENCES } } })
    const palettes = wrapper.get('[aria-label="KTV 渐变色"]').findAll('[data-ktv-palette]')

    expect(palettes.map((palette) => palette.attributes('data-ktv-palette')))
      .toEqual(['sea', 'aurora', 'sunset', 'berry', 'crimson', 'custom'])
    expect(palettes.every((palette) => palette.find('.ktv-gradient-preview').exists())).toBe(true)
    expect(palettes.every((palette) => palette.get('.ktv-gradient-preview').attributes('style')?.includes('linear-gradient'))).toBe(true)
    expect(palettes[0]?.attributes('aria-pressed')).toBe('true')
    expect(wrapper.get('.settings-copy').text()).toContain('同步应用于歌词填色和播放波形')
  })

  it('shows both named palettes and saves the chosen appearance', async () => {
    const wrapper = mount(SettingsView, { props: { preferences: { ...DEFAULT_PREFERENCES } } })
    const modes = wrapper.get('[aria-label="主题模式"]').findAll('button.ant-btn')
    expect(modes.map((mode) => mode.text())).toEqual(['云雾白', '曜石黑', '午夜蓝', '松石绿', '经典云红', '黑胶绯红'])
    expect(modes[0].attributes('aria-pressed')).toBe('true')
    await modes[1].trigger('click')
    expect(wrapper.emitted('update:preferences')?.at(-1)?.[0]).toMatchObject({ theme: 'dark' })
    await modes[2].trigger('click')
    expect(wrapper.emitted('update:preferences')?.at(-1)?.[0]).toMatchObject({theme:'midnight'})
    for (const [index, theme] of [[4, 'cloud'], [5, 'vinyl']] as const) {
      await modes[index].trigger('click')
      expect(wrapper.emitted('update:preferences')?.at(-1)?.[0]).toMatchObject({ theme })
    }
    await wrapper.get('[aria-label="跟随系统"]').trigger('click')
    expect(wrapper.emitted('update:preferences')?.at(-1)?.[0]).toMatchObject({ theme: 'system' })
    await wrapper.get('[aria-label="自定义强调色"]').setValue('#ac63cd')
    expect(wrapper.emitted('update:preferences')?.at(-1)?.[0]).toMatchObject({color:'#ac63cd'})
    expect(wrapper.findAll('.theme-swatches .ant-btn')).toHaveLength(7)
    expect(wrapper.get('.theme-swatches [aria-pressed="true"]').classes()).toContain('ant-btn')
    expect(wrapper.get('[aria-label="跟随主题配色"]').attributes('aria-pressed')).toBe('true')
    expect(wrapper.findAll('.lyric-format-options .ant-btn')).toHaveLength(2)
    expect(wrapper.findAll('.ktv-palette-option.ant-btn')).toHaveLength(6)
    wrapper.unmount()
  })

  it('explains how LRC and SRT lyric downloads differ', () => {
    const wrapper = mount(SettingsView, { props: { preferences: { ...DEFAULT_PREFERENCES } } })
    const formats = wrapper.get('[aria-label="歌词格式"]')

    expect(formats.text()).toContain('带时间标签，适合音乐播放器')
    expect(formats.text()).toContain('字幕文件，适合视频播放和剪辑')
  })

  it('preserves a custom color when switching back to a named gradient', async () => {
    const wrapper = mount(SettingsView, {
      props: { preferences: { ...DEFAULT_PREFERENCES, ktvPalette: 'custom', ktvColor: '#123456' } },
    })

    await wrapper.get('[data-ktv-palette="aurora"]').trigger('click')

    expect(wrapper.emitted('update:preferences')?.[0]?.[0]).toMatchObject({ ktvPalette: 'aurora', ktvColor: '#123456' })
  })
})
