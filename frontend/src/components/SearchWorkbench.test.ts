import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import SearchWorkbench from './SearchWorkbench.vue'
import { chooseQuality, openQualityMenu } from '../test/select'

describe('SearchWorkbench', () => {
  const props = { mode: 'search' as const, query: '', quality: 'lossless', busy: false }

  it('uses keyboard selection for desktop recent searches', async () => {
    const wrapper = mount(SearchWorkbench,{props:{...props,recent:['九万字','错位时空']}})
    const input=wrapper.get('.query-input input')
    await input.trigger('focus')
    await input.trigger('keydown',{key:'ArrowUp'})
    expect(wrapper.get('.chosen').text()).toContain('错位时空')
    await input.trigger('keydown',{key:'Enter'})
    expect(wrapper.emitted('submit')?.[0]).toEqual([{mode:'search',query:'错位时空',quality:'lossless'}])
    expect(wrapper.find('.recent-search').exists()).toBe(false)
    wrapper.unmount()
  })

  it('filters local suggestions and extracts a pasted music share on mobile', async () => {
    const media = window.matchMedia('(max-width: 800px)')
    const phone = vi.spyOn(window, 'matchMedia').mockReturnValue({ ...media, matches:true, addEventListener(){}, removeEventListener(){} })
    const wrapper = mount(SearchWorkbench, { props:{ ...props, smart:true, recent:['错位时空','九万字'], query:'时空' } })
    try {
      const input = wrapper.get('.query-input input')
      await input.trigger('focus')
      expect(wrapper.get('.recent-search b').text()).toBe('时空')
      expect(wrapper.get('.recent-search').text()).not.toContain('九万字')
      await input.trigger('paste', { clipboardData:{getData:()=> '分享一首歌 https://music.163.com/song?id=42 （来自网易云音乐）'} })
      expect(wrapper.emitted('update:query')?.at(-1)).toEqual(['https://music.163.com/song?id=42'])
      expect(wrapper.emitted('submit')).toBeUndefined()
    } finally {
      wrapper.unmount()
      phone.mockRestore()
    }
  })

  it('only reads clipboard on tap and waits for submission', async()=>{
    const phone=vi.spyOn(window,'matchMedia').mockReturnValue({...window.matchMedia(''),matches:true,addEventListener(){},removeEventListener(){}})
    const readText=vi.fn().mockResolvedValue('分享歌单 https://music.163.com/playlist?id=123 。')
    const old=Object.getOwnPropertyDescriptor(navigator,'clipboard')
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{readText}})
    const wrapper=mount(SearchWorkbench,{props:{...props,smart:true}})
    try {
      expect(readText).not.toHaveBeenCalled()
      await wrapper.get('.paste-share').trigger('click')
      expect(wrapper.emitted('update:query')).toEqual([['https://music.163.com/playlist?id=123']])
      expect(wrapper.emitted('submit')).toBeUndefined()
    } finally {
      wrapper.unmount()
      phone.mockRestore()
      if(old) Object.defineProperty(navigator,'clipboard',old)
      else Reflect.deleteProperty(navigator,'clipboard')
    }
  })

  it('shows all seven available modes in order and updates mode-specific copy', async () => {
    const wrapper = mount(SearchWorkbench, { props })
    expect(wrapper.findAll('[data-mode]').map((button) => button.text())).toEqual([
      '单曲', '歌单', '专辑', '歌手', '榜单', '搜索', '下载',
    ])
    expect(wrapper.findAll('[data-mode].ant-btn')).toHaveLength(7)

    const cases = [
      ['single', '输入歌曲 URL 或 ID', '支持单曲分享链接或直接输入数字ID', '在此输入网易云音乐单曲链接或ID', '开始解析'],
      ['playlist', '输入歌单 ID 或链接', '支持歌单分享链接或直接输入数字ID', '在此输入网易云音乐歌单链接或ID', '开始解析'],
      ['album', '输入专辑 ID 或链接', '支持专辑分享链接或直接输入数字ID', '在此输入网易云音乐专辑链接或ID', '开始解析'],
      ['artist', '输入歌手 ID 或链接', '支持歌手主页链接（artist?id=xxx）或直接输入数字ID，解析热门歌曲', '在此输入歌手ID或主页链接', '开始解析'],
      ['toplist', '官方榜单', '点击榜单卡片即可解析对应榜单曲目（无需输入）', '', '开始解析'],
      ['search', '输入搜索关键词', '支持歌曲名、歌手名、专辑名关键词搜索', '在此输入关键词进行搜索', '开始搜索'],
      ['download', '输入歌曲 URL 或 ID', '支持网易云音乐单曲链接或数字 ID', '在此输入网易云音乐单曲链接或ID', '开始下载'],
    ] as const

    for (const [mode, title, hint, placeholder, submitLabel] of cases) {
      await wrapper.setProps({ mode })
      expect(wrapper.get('.mode-title').text()).toBe(title)
      expect(wrapper.get('.mode-hint').text()).toBe(hint)
      const input = wrapper.find('.query-input input')
      expect(input.exists() ? input.attributes('placeholder') : '').toBe(placeholder)
      if (mode === 'toplist') expect(wrapper.find('.submit-button').exists()).toBe(false)
      else expect(wrapper.get('.submit-button').text()).toContain(submitLabel)
      expect(wrapper.find('.quality-field').exists()).toBe(mode !== 'toplist')
      expect(wrapper.find('.input-field').exists()).toBe(mode !== 'toplist')
    }
  })

  it('matches mode buttons and switches the input placeholder when props change', async () => {
    const wrapper = mount(SearchWorkbench, {
      props: { mode: 'search', query: '', quality: 'lossless', busy: false },
    })
    expect(wrapper.findAll('[data-mode]')).toHaveLength(7)
    await wrapper.setProps({ mode: 'single' })
    expect(wrapper.get('.query-input input').attributes('placeholder')).toBe('在此输入网易云音乐单曲链接或ID')
  })

  it('submits the selected mode, query, and quality together', async () => {
    const wrapper = mount(SearchWorkbench, {
      props: { mode: 'search', query: '', quality: 'lossless', busy: false },
    })

    await wrapper.get('.query-input input').setValue('周杰伦')
    expect(wrapper.emitted('update:query')?.[0]?.[0]).toBe('周杰伦')
    await wrapper.setProps({ query: '周杰伦' })
    await wrapper.find('form').trigger('submit')

    expect(wrapper.emitted('submit')?.[0]?.[0]).toEqual({
      mode: 'search',
      query: '周杰伦',
      quality: 'lossless',
    })
    expect(wrapper.get('.submit-button').classes()).toContain('ant-btn')
    expect(wrapper.get('.query-input').classes()).toContain('ant-input-affix-wrapper')
  })

  it('lets search users select a quality for result parsing and downloads', async () => {
    const wrapper = mount(SearchWorkbench, {
      props: { mode: 'search', query: 'Blue Bird', quality: 'standard', busy: false },
      attachTo: document.body,
    })

    await chooseQuality(wrapper.get('.quality-field'), '极高音质')

    expect(wrapper.emitted('update:quality')?.[0]?.[0]).toBe('exhigh')
    wrapper.unmount()
  })

  it('shows the selected quality and offers all nine options in the menu', async () => {
    const wrapper = mount(SearchWorkbench, {
      props: { mode: 'single', query: '', quality: 'vivid', busy: false },
      attachTo: document.body,
    })

    const field = wrapper.get('.quality-field')
    const input = field.get<HTMLInputElement>('input[role="combobox"]')
    expect(input.element.labels?.[0]?.textContent).toBe('解析音质')
    expect(field.get('.ant-select-selection-item').text()).toBe('臻音全景声')
    const menu = await openQualityMenu(field)
    expect(menu.findAll('.ant-select-item-option-content').map((option) => option.text())).toEqual([
      '标准音质', '极高音质', '无损音质', 'Hi-Res', '沉浸环绕声', '高清环绕声', '超清母带', '臻音全景声', '杜比全景声',
    ])
    expect(menu.get('[title="臻音全景声"]').attributes('aria-selected')).toBe('true')
    wrapper.unmount()
  })
})
