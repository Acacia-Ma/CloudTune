import { mount } from '@vue/test-utils'
import { effectScope, nextTick, ref } from 'vue'
import { expect, it, vi } from 'vitest'
import LyricPanel from './LyricPanel.vue'
import PlayerProgress from './PlayerProgress.vue'
import QueueToolbar from './QueueToolbar.vue'
import { offsetKey, queueContext, useLyricDelay } from '../utils/playerContext'

it('keeps seek, preview and local timing in sync without modifying lyrics', async () => {
  const id = ref('offset-test')
  const scope = effectScope()
  const delay = scope.run(() => useLyricDelay(() => id.value))!
  const global = { provide: { [offsetKey]: delay } }
  const lyric = '[00:01.00]First\n[00:05.00]Second'
  const panel = mount(LyricPanel, { props: { lyric, currentTime: 5.1 }, global })
  const progress = mount(PlayerProgress, { props: { lyric, seconds: 1, duration: 60, disabled: false }, global })
  try {
    await panel.get('[aria-label="歌词同步"]').trigger('click')
    await panel.get('.sync-box button:last-child').trigger('click')
    expect(panel.get('.lyric-line.active').text()).toBe('First')
    await panel.findAll('.lyric-line')[1].trigger('click')
    expect(panel.emitted('seek')).toEqual([[5.5]])
    const input = progress.get('input')
    ;(input.element as HTMLInputElement).value = '5.1'
    await input.trigger('input')
    expect(progress.get('.seek-tip b').text()).toBe('First')
    id.value = 'offset-test-other'
    await nextTick()
    expect(delay.value).toBe(0)
    id.value = 'offset-test'
    await nextTick()
    expect(delay.value).toBe(0.5)
    await panel.get('[title="重置歌词偏移"]').trigger('click')
    expect(progress.get('.seek-tip b').text()).toBe('Second')
    await progress.setProps({ lyric: 'plain lyrics' })
    expect(progress.find('.seek-tip b').exists()).toBe(false)
  } finally {
    scope.stop()
    panel.unmount()
    progress.unmount()
    localStorage.removeItem('ct_lyric_delay:offset-test')
  }
})

it('reports partial durations honestly and subtracts elapsed time from the current round', async () => {
  const tracks = [{ id: 1, name: 'One', durationMs: 120000 }, { id: 2, name: 'Two' }]
  const toolbar = mount(QueueToolbar, {
    props: { tracks, id: 1, modelValue: '' },
    global: { provide: { [queueContext]: {
      elapsed: ref(61), duration: ref(120), mode: ref('列表循环'), radio: ref(),
    } } },
  })
  expect(toolbar.text()).toContain('已知时长 2 分 · 1 首时长未知')
  await toolbar.setProps({ tracks: [tracks[0], { ...tracks[1], durationMs: 60000 }] })
  expect(toolbar.text()).toContain('总时长 3 分 · 本轮剩余 1 分 59 秒')
  expect(toolbar.text()).toContain('列表循环')
  await toolbar.setProps({ tracks: [tracks[0], { ...tracks[1], durationMs: 60000, failed:true }] })
  expect(toolbar.text()).toContain('总时长 2 分 · 本轮剩余 59 秒 · 1 首不可用')
  toolbar.unmount()
})

it('pins the current song only when it scrolls out of view, and offers a jump back', async () => {
  let visible!: (shown: boolean) => void
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: (entries: object[]) => void) {
      visible = shown => callback([{ isIntersecting: shown, boundingClientRect: { height: 52 } }])
    }
    observe() {}
    disconnect() {}
  })
  const wrapper = mount({
    components: { QueueToolbar },
    template: '<div><QueueToolbar :tracks="tracks" :id="1" model-value="" /><div class="queue-item current" /></div>',
    setup: () => ({ tracks: [{ id: 1, name: 'First', artists: 'Artist' }] }),
  })
  try {
    await nextTick()
    visible(false)
    await nextTick()
    expect(wrapper.get('.pinned').text()).toContain('First')
    await wrapper.get('.pinned').trigger('click')
    expect(wrapper.getComponent(QueueToolbar).emitted('locate')).toHaveLength(1)
    visible(true)
    await nextTick()
    expect(wrapper.find('.pinned').exists()).toBe(false)
  } finally { wrapper.unmount(); vi.unstubAllGlobals() }
})

it('shows disjoint buffered ranges and toggles remaining time', async () => {
  const player = mount(PlayerProgress, { props:{ seconds:15,duration:100,disabled:false,buffered:[[0,30],[60,80]] } })
  expect(player.get('input').element.style.backgroundImage).toContain('60%')
  await player.get('button').trigger('click')
  expect(player.get('button').text()).toContain('1:25')
  player.unmount()
})
