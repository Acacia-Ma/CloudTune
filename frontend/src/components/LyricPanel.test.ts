import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { describe, expect, it } from 'vitest'
import LyricPanel from './LyricPanel.vue'

describe('LyricPanel', () => {
  it('emits the selected lyric start time in seconds', async () => {
    const wrapper = mount(LyricPanel, {
      props: {
        lyric: '[00:05.20]first line\n[00:08.10]second line',
        translation: '',
        yrc: '',
        currentTime: 0,
        twoLine: true,
        ktvPalette: 'sea',
        ktvColor: '',
      },
    })

    await wrapper.findAll('[data-lyric-index]')[1].trigger('click')

    expect(wrapper.emitted('seek')).toEqual([[8.1]])
  })

  it('renders translations as a second line or inline according to the preference', async () => {
    const wrapper = mount(LyricPanel, {
      props: {
        lyric: '[00:05.20]first line',
        translation: '[00:05.20]译文',
        yrc: '',
        currentTime: 5.2,
        twoLine: true,
      },
    })

    expect(wrapper.find('.lyric-translation').text()).toBe('译文')
    await wrapper.setProps({ twoLine: false })
    expect(wrapper.find('.lyric-translation').exists()).toBe(false)
    expect(wrapper.find('.lyric-inline-translation').text()).toBe('（译文）')
  })

  it('keeps future lyric lines unfilled until their timestamp starts', () => {
    const wrapper = mount(LyricPanel, {
      props: {
        lyric: '[00:05.20]first line\n[00:08.10]second line',
        translation: '',
        yrc: '',
        currentTime: 5.2,
        twoLine: true,
      },
    })

    const styles = wrapper.findAll('.lyric-main').map((line) => line.attributes('style') || '')

    expect(styles[0]).toContain('--line-progress: 100%')
    expect(styles[1]).toContain('--line-progress: 0%')
  })

  it('colors only the YRC word that is currently being sung', async () => {
    const wrapper = mount(LyricPanel, {
      props: {
        lyric: '',
        yrc: '[1000,2000](1000,500,0)current(1800,500,0)future',
        currentTime: 1.25,
        twoLine: true,
        ktvPalette: 'berry',
      },
    })
    await nextTick()
    const words = wrapper.findAll('.lyric-word')

    expect(words.map((word) => word.text())).toEqual(['current', 'future'])
    expect((words[0].element as HTMLElement).style.getPropertyValue('--word-progress')).toBe('50.0%')
    expect(words[0].classes()).toContain('word-active')
    expect((words[1].element as HTMLElement).style.getPropertyValue('--word-progress')).toBe('0.0%')
    expect(words[1].classes()).not.toContain('word-active')
    expect(words[1].classes()).not.toContain('word-sung')
    wrapper.unmount()
  })

  it('fills YRC words individually and clears their fill when seeking backwards', async () => {
    const wrapper = mount(LyricPanel, {
      props: {
        lyric: '[00:01.00]整行歌词',
        yrc: '[1000,2000](1000,500,0)你(1500,500,0)好(2200,800,0)吗\n[4000,1000](4000,1000,0)后',
        currentTime: 1.25,
      },
    })
    await nextTick()
    const progress = () => wrapper.findAll('.lyric-word').map((word) => (word.element as HTMLElement).style.getPropertyValue('--word-progress'))

    expect(progress()).toEqual(['50.0%', '0.0%', '0.0%', '0.0%'])
    await wrapper.setProps({ currentTime: 1.75 })
    expect(progress()).toEqual(['100.0%', '50.0%', '0.0%', '0.0%'])
    await wrapper.setProps({ currentTime: 2.6 })
    expect(progress()).toEqual(['100.0%', '100.0%', '50.0%', '0.0%'])
    await wrapper.setProps({ currentTime: 4.5 })
    expect(progress()).toEqual(['100.0%', '100.0%', '100.0%', '50.0%'])
    await wrapper.setProps({ currentTime: 0.9 })
    expect(progress()).toEqual(['0.0%', '0.0%', '0.0%', '0.0%'])
    wrapper.unmount()
  })

  it('resets word states by line when adjacent YRC timestamps overlap', async () => {
    const wrapper = mount(LyricPanel, {
      props: {
        lyric: '',
        yrc: '[1000,3000](1000,3000,0)前\n[2000,1000](2000,1000,0)今\n[4000,1000](2100,1000,0)后',
        currentTime: 2.5,
      },
    })
    await nextTick()
    const progress = wrapper.findAll('.lyric-word').map((word) => (word.element as HTMLElement).style.getPropertyValue('--word-progress'))

    expect(progress).toEqual(['100.0%', '50.0%', '0.0%'])
    wrapper.unmount()
  })

  it('initializes replacement YRC data even when playback time and line index stay the same', async () => {
    const wrapper = mount(LyricPanel, {
      props: {
        lyric: '',
        yrc: '[1000,2000](1000,1000,0)旧(2000,1000,0)词',
        currentTime: 1.5,
      },
    })
    await nextTick()

    await wrapper.setProps({ yrc: '[1000,2000](1000,2000,0)新(3000,500,0)词' })

    const words = wrapper.findAll('.lyric-word')
    expect(words.map((word) => (word.element as HTMLElement).style.getPropertyValue('--word-progress')))
      .toEqual(['25.0%', '0.0%'])
    expect(words[0].classes()).toContain('word-active')
    expect(words[1].classes()).not.toContain('word-active')
    wrapper.unmount()
  })

  it('supports zero-duration YRC words without coloring them before their start time', async () => {
    const wrapper = mount(LyricPanel, {
      props: {
        lyric: '',
        yrc: '[1000,2000](1000,1000,0)你(2000,0,0)！',
        currentTime: 1.9,
      },
    })
    await nextTick()
    const word = () => wrapper.findAll('.lyric-word')[1]
    expect(word().classes()).not.toContain('word-sung')
    await wrapper.setProps({ currentTime: 2 })
    expect(word().classes()).toContain('word-sung')
    wrapper.unmount()
  })
})
