import { flushPromises, mount } from '@vue/test-utils'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AudioPlayer from './AudioPlayer.vue'
import type { SongDetails } from '../types/music'

const song = (id: number, url: string): SongDetails => ({
  id, name: `Song ${id}`, ar_name: 'Artist', al_name: 'Album', pic: '',
  level: 'lossless', url, size: '', lyric: '', tlyric: '', yrc: '',
})
const queue = [
  { id: 1, name: 'Song 1', artists: 'Artist' },
  { id: 2, name: 'Song 2', artists: 'Artist' },
]

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})
const nativeLoad = HTMLMediaElement.prototype.load
const nativePause = HTMLMediaElement.prototype.pause
beforeEach(() => {
  localStorage.removeItem('ct_player_volume')
  Object.defineProperty(HTMLMediaElement.prototype, 'load', { configurable: true, value: vi.fn() })
  Object.defineProperty(HTMLMediaElement.prototype, 'pause', { configurable: true, value: vi.fn() })
})
afterAll(() => Object.defineProperty(HTMLMediaElement.prototype, 'load', {
  configurable: true,
  value: nativeLoad,
}))
afterAll(() => Object.defineProperty(HTMLMediaElement.prototype, 'pause', {
  configurable: true,
  value: nativePause,
}))

describe('AudioPlayer', () => {
  it('exchanges records for tracks sharing a cover but keeps the record on a source refresh', async () => {
    const image = new Image()
    vi.spyOn(window, 'Image').mockImplementation(() => image)
    const track = (id: number, url: string) => ({ ...song(id, url), pic: '/album.jpg' })
    const wrapper = mount(AudioPlayer, { props: { song: track(1, '/one'), queue } })
    try {
      image.dispatchEvent(new Event('load'))
      await flushPromises()
      const sleeve = wrapper.get('.detail-sleeve').element
      const record = wrapper.get('.record-stage .record').element
      await wrapper.setProps({ song: track(1, '/renewed') })
      expect(wrapper.get('.detail-sleeve').element).toBe(sleeve)
      expect(wrapper.get('.record-stage .record').element).toBe(record)
      await wrapper.setProps({ song: track(2, '/two') })
      expect(wrapper.get('.detail-sleeve').element).not.toBe(sleeve)
      expect(wrapper.get('.record-stage .record').element).not.toBe(record)
    } finally { wrapper.unmount() }
  })

  it('follows the transport direction across queue boundaries and shortens rapid swaps', async () => {
    vi.useFakeTimers()
    const wrapper = mount(AudioPlayer, { props: { song: song(1, '/one'), queue } })
    try {
      const stage = wrapper.get('.record-stage').element as HTMLElement
      const steps = wrapper.findAll('.step-button')
      await steps[0].trigger('click')
      await wrapper.setProps({ song: song(2, '/two') })
      expect(stage.style.getPropertyValue('--step')).toBe('-1')
      expect(stage.style.getPropertyValue('--exchange')).toBe('740ms')
      await steps[1].trigger('click')
      await wrapper.setProps({ song: song(1, '/one') })
      expect(stage.style.getPropertyValue('--step')).toBe('1')
      expect(stage.style.getPropertyValue('--exchange')).toBe('285ms')
    } finally { wrapper.unmount() }
  })

  it('keeps the previous sleeve until the latest track loads and ignores late callbacks', async () => {
    vi.useFakeTimers()
    const image = new Image()
    vi.spyOn(window, 'Image').mockImplementation(() => image)
    const track = (id: number) => ({ ...song(id, '/audio'), pic:'/' + id + '.jpg' })
    const wrapper = mount(AudioPlayer, { props: { song:track(1), queue } })
    try {
      image.dispatchEvent(new Event('load'))
      await wrapper.setProps({ song:track(2) })
      const stale = image.onload!
      await vi.advanceTimersByTimeAsync(900)
      expect(wrapper.get('.detail-sleeve').attributes('src')).toBe('/1.jpg')
      await wrapper.setProps({ song:track(3) })
      image.dispatchEvent(new Event('load'))
      stale.call(image, new Event('load'))
      await wrapper.vm.$nextTick()
      expect(wrapper.get('.detail-sleeve').attributes('src')).toBe('/3.jpg')
      expect(wrapper.get('.record-stage .rotor img').attributes('src')).toBe('/3.jpg')
    } finally { wrapper.unmount() }
  })

  it('tries alternate sized album covers and keeps a square sleeve on failure', async () => {
    const image = new Image()
    vi.spyOn(window, 'Image').mockImplementation(() => image)
    const track = { ...song(1, '/one'), pic:'http://p3.music.126.net/abc/1.jpg' }
    const wrapper = mount(AudioPlayer, { props:{ song:track, queue } })
    try {
      expect(image.src).toBe('https://p3.music.126.net/abc/1.jpg?param=800y800')
      image.dispatchEvent(new Event('error'))
      expect(image.src).toBe('https://p4.music.126.net/abc/1.jpg?param=800y800')
      image.dispatchEvent(new Event('load'))
      await wrapper.vm.$nextTick()
      expect(wrapper.get('.detail-sleeve').attributes('src')).toBe(image.src)
      await wrapper.setProps({ song:{ ...track, id:2, pic:'/missing.jpg' } })
      image.dispatchEvent(new Event('error'))
      await wrapper.vm.$nextTick()
      expect(wrapper.get('.detail-sleeve').attributes('src')).toBe('/assets/album-sleeve.svg')
      expect(wrapper.get('.record-stage .rotor img').attributes('src')).toBe('/assets/album-sleeve.svg')
    } finally { wrapper.unmount() }
  })

  it.each([1, 2])('cycles mini playback modes with %i tracks without switching songs', async count => {
    const wrapper = mount(AudioPlayer, {
      props: { song: song(1, '/one'), queue: queue.slice(0, count), minimized: true },
      global: { stubs: { teleport: true } },
    })
    try {
      expect(wrapper.findAll('.mini-actions .mini-mode')).toHaveLength(1)
      const button = wrapper.get('.mini-mode')
      expect(button.attributes('aria-label')).toContain('播放模式：列表循环')
      const modes = count === 1 ? ['one', 'all'] : ['one', 'shuffle', 'all']
      for (const mode of modes) {
        await button.trigger('click')
        const state = wrapper.vm.snapshot()
        expect(state.loop).toBe(mode === 'shuffle' ? 'off' : mode)
        expect(state.shuffle).toHaveLength(mode === 'shuffle' ? count : 0)
      }
      expect(wrapper.emitted('selectTrack')).toBeUndefined()
    } finally { wrapper.unmount() }
  })

  it('restores legacy sequential playback as list repeat and resets feedback on every click', async () => {
    vi.useFakeTimers()
    const wrapper = mount(AudioPlayer, { props: { queue, song: { ...song(2, '/two'),
      resume: { position: 10, duration: 100, modes: { loop: 'off', shuffle: [] } } } } })
    try {
      const mode = wrapper.get('.playback-options .playback-mode')
      expect(mode.attributes('data-feedback')).toBeUndefined()
      await wrapper.get('audio').trigger('ended')
      expect(wrapper.emitted('selectTrack')?.[0]).toEqual([queue[0], true])
      await mode.trigger('click')
      expect(mode.attributes('data-feedback')).toBe('单曲循环')
      await vi.advanceTimersByTimeAsync(1000)
      await mode.trigger('click')
      await vi.advanceTimersByTimeAsync(1499)
      expect(mode.attributes('data-feedback')).toBe('随机播放')
      await vi.advanceTimersByTimeAsync(1)
      expect(mode.attributes('data-feedback')).toBeUndefined()
      await wrapper.setProps({ queue: [queue[1]] })
      expect(wrapper.vm.snapshot().loop).toBe('all')
    } finally { wrapper.unmount() }
  })

  it('prepares the next source in the final 18 seconds and cancels on pause', async () => {
    const wrapper = mount(AudioPlayer, { props: { song: song(1, '/one'), queue } })
    try {
      const audio = wrapper.get('audio')
      Object.defineProperty(audio.element, 'duration', { value: 100 })
      await audio.trigger('loadedmetadata')
      await audio.trigger('play')
      audio.element.currentTime = 81
      await audio.trigger('timeupdate')
      expect(wrapper.emitted('prepare')).toBeUndefined()
      audio.element.currentTime = 82
      await audio.trigger('timeupdate')
      expect(wrapper.emitted('prepare')).toEqual([[queue[1]]])
      await audio.trigger('pause')
      expect(wrapper.emitted('prepare')?.[1]).toEqual([undefined])
    } finally { wrapper.unmount() }
  })

  it('keeps manual order in shuffle and restores original order on toggle', async () => {
    const third = { id: 3, name: 'Third' }
    const wrapper = mount(AudioPlayer, { props: { song: song(1, '/one'), queue } })
    try {
      for (let i = 0; i < 2; i++) await wrapper.get('.playback-options .playback-mode').trigger('click')
      wrapper.vm.setOrder([queue[0], third, queue[1]], true)
      await wrapper.setProps({ queue: [...queue, third] })
      expect(wrapper.vm.orderedTracks.map(t => t.id)).toEqual([1,3,2])
      await wrapper.get('.playback-options .playback-mode').trigger('click')
      expect(wrapper.vm.orderedTracks.map(t => t.id)).toEqual([1,2,3])
    } finally { wrapper.unmount() }
  })

  it('finds an album in the mini queue, locates the current song and folds without closing', async () => {
    const wrapper = mount(AudioPlayer, { props: { song: song(1, '/one'), minimized: true,
      queue: [queue[0], { ...queue[1], album: 'City Lights' }] }, global: { stubs: { teleport: true } } })
    try {
      await wrapper.get('.queue-trigger').trigger('click')
      await wrapper.get('[aria-label="搜索队列"]').trigger('click')
      await wrapper.get('input[type="search"]').setValue('lights')
      expect(wrapper.findAll('.queue-track')).toHaveLength(1)
      expect(wrapper.get('.summary').text()).toContain('匹配 1 / 2 首')
      expect(wrapper.get('.queue-track mark').text()).toBe('Lights')
      await wrapper.get('[aria-label="整理队列"]').trigger('click')
      expect(wrapper.get('.options').text()).not.toContain('清空其他')
      await wrapper.get('[aria-label="定位当前歌曲"]').trigger('click')
      expect(wrapper.findAll('.queue-track')).toHaveLength(2)
      await wrapper.get('[aria-label="收起队列"]').trigger('click')
      await wrapper.get('.fold').trigger('click')
      expect(wrapper.get('.mini-player').classes()).toContain('folded')
      expect(wrapper.emitted('close')).toBeUndefined()
    } finally { wrapper.unmount() }
  })

  it('keeps pure mode on pointer, wheel and pause until explicit exit', async () => {
    vi.useFakeTimers()
    const wrapper = mount(AudioPlayer, {
      props: { song: song(1, '/one') },
      global: { stubs: { teleport: true } },
    })
    const stage = wrapper.get('dialog').element as HTMLDialogElement
    stage.showModal = () => { stage.open = true }
    try {
      await wrapper.get('.stage-open').trigger('click')
      await wrapper.get('audio').trigger('play')
      const dialog = () => wrapper.get('dialog')
      await dialog().get('.pure-toggle').trigger('click')
      await dialog().trigger('pointermove')
      expect(dialog().classes()).toContain('pure-awake')
      for (const event of ['pointerdown','pointerup','wheel','focusin','keydown']) {
        await dialog().trigger(event)
        expect(dialog().classes()).toContain('controls-hidden')
      }
      await wrapper.get('audio').trigger('pause')
      await vi.advanceTimersByTimeAsync(2000)
      expect(dialog().classes()).not.toContain('pure-awake')
      expect(dialog().find('.pure-progress').exists()).toBe(true)
      await dialog().trigger('pointermove')
      await dialog().get('.pure-exit').trigger('click')
      expect(dialog().classes()).not.toContain('controls-hidden')
      expect(dialog().find('.pure-progress').exists()).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it('hides immersive controls only during uninterrupted playback and wakes on interaction', async () => {
    vi.useFakeTimers()
    const wrapper = mount(AudioPlayer, {
      props: { song: song(1, '/one') },
      global: { stubs: { teleport: true } },
    })
    const dialog = wrapper.get('dialog')
    const stage = dialog.element as HTMLDialogElement
    stage.showModal = () => { stage.open = true }
    try {
      await wrapper.get('.stage-open').trigger('click')
      await wrapper.get('audio').trigger('play')
      await vi.advanceTimersByTimeAsync(3100)
      expect(wrapper.get('dialog').classes()).toContain('controls-hidden')
      await wrapper.get('dialog').trigger('pointermove')
      expect(wrapper.get('dialog').classes()).not.toContain('controls-hidden')
      await wrapper.get('audio').trigger('waiting')
      await vi.advanceTimersByTimeAsync(3100)
      expect(wrapper.get('dialog').classes()).not.toContain('controls-hidden')
      await wrapper.get('audio').trigger('playing')
      await vi.advanceTimersByTimeAsync(3100)
      expect(wrapper.get('dialog').classes()).toContain('controls-hidden')
      await wrapper.get('audio').trigger('pause')
      await vi.advanceTimersByTimeAsync(3100)
      expect(wrapper.get('dialog').classes()).not.toContain('controls-hidden')
    } finally {
      wrapper.unmount()
    }
  })

  it('starts a queued song without expanding the mini player and closes with Escape', async () => {
    const wrapper = mount(AudioPlayer, {
      props: { song: song(1, '/one'), queue, minimized: true },
      global: { stubs: { teleport: true } },
    })
    try {
      await wrapper.get('.queue-trigger').trigger('click')
      expect(wrapper.get('.queue-track[aria-current=true]').text()).toContain('Song 1')
      await wrapper.findAll('.queue-track')[1].trigger('click')
      expect(wrapper.emitted('selectTrack')).toEqual([[queue[1], true]])
      expect(wrapper.emitted('expand')).toBeUndefined()
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      await flushPromises()
      expect(wrapper.find('.queue-panel').exists()).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it('keeps queue boundaries in sync with shuffle and loop modes', async () => {
    const wrapper = mount(AudioPlayer, { props: { song: song(1, '/one'), queue } })
    const prev = wrapper.get<HTMLButtonElement>('[aria-label="上一首"]')
    const next = wrapper.get<HTMLButtonElement>('[aria-label="下一首"]')
    expect(prev.element.disabled).toBe(false)
    const mode = wrapper.get('.playback-options .playback-mode')
    for (let i = 0; i < 2; i++) await mode.trigger('click')
    await wrapper.setProps({ song: song(2, '/two') })
    expect(next.element.disabled).toBe(false)
    await wrapper.get('audio').trigger('ended')
    expect(wrapper.emitted('selectTrack')?.[0]).toEqual([queue[0], true])
    expect(prev.element.disabled).toBe(false)
    await mode.trigger('click')
    expect(next.element.disabled).toBe(false)
    await next.trigger('click')
    expect(wrapper.emitted('selectTrack')?.[1]).toEqual([queue[0], false])
    await mode.trigger('click')
    expect(next.element.disabled).toBe(true)
    wrapper.unmount()
  })

  it('reshuffles every full round without repeating the last song and can go back across rounds', async () => {
    const tracks = [...queue,{ id:3, name:'Third' },{ id:4, name:'Unavailable', failed:true }]
    const wrapper = mount(AudioPlayer, { props:{ song:song(1,'/1'), queue:tracks } })
    try {
      const mode = wrapper.get('.playback-options .playback-mode')
      await mode.trigger('click')
      await mode.trigger('click')
      const heard = [1]
      for (let i=0; i<6; i++) {
        await wrapper.get('audio').trigger('ended')
        const id = (wrapper.emitted('selectTrack')![i][0] as {id:number}).id
        expect(id).not.toBe(heard[i])
        heard.push(id)
        await wrapper.setProps({song:song(id,'/'+id)})
      }
      expect(heard.slice(0,3).sort()).toEqual([1,2,3])
      expect(heard.slice(3,6).sort()).toEqual([1,2,3])
      await wrapper.get('[aria-label="上一首"]').trigger('click')
      expect(wrapper.emitted('selectTrack')![6][0]).toMatchObject({id:heard[5]})
    } finally { wrapper.unmount() }
  })

  it('returns to a manually chosen track after going back in shuffle', async () => {
    const tracks = [...queue,{id:3,name:'Third'}]
    const wrapper = mount(AudioPlayer,{ props:{song:{...song(1,'/1'),resume:{
      position:0,duration:123,modes:{shuffle:[0,1,2],loop:'off'}
    }},queue:tracks} })
    try {
      await wrapper.setProps({song:song(3,'/3')})
      await wrapper.get('[aria-label="上一首"]').trigger('click')
      await wrapper.setProps({song:song(1,'/1')})
      expect(wrapper.vm.snapshot().forward).toEqual(['3'])
      await wrapper.get('[aria-label="下一首"]').trigger('click')
      expect(wrapper.emitted('selectTrack')![1][0]).toMatchObject({id:3})
    } finally { wrapper.unmount() }
  })

  it('shows buffering on play and waiting without disabling pause', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
    const wrapper = mount(AudioPlayer, { props: { song: song(1, '/one') } })
    const play = wrapper.get('.player-play')
    await play.trigger('click')
    expect(play.attributes('aria-busy')).toBe('true')
    await wrapper.get('audio').trigger('playing')
    expect(play.attributes('aria-busy')).toBe('false')
    await wrapper.get('audio').trigger('waiting')
    expect(play.attributes('aria-busy')).toBe('true')
    await play.trigger('click')
    expect(play.attributes('aria-busy')).toBe('false')
    wrapper.unmount()
  })

  it('previews a drag without interrupting playback until commit', async () => {
    const wrapper = mount(AudioPlayer, { props: { song: song(1, '/one') } })
    const audio = wrapper.get('audio')
    Object.defineProperty(audio.element, 'duration', { value: 180 })
    await audio.trigger('loadedmetadata')
    const seek = wrapper.get<HTMLInputElement>('.player-seek')
    seek.element.value = '91'
    await seek.trigger('input')
    expect(wrapper.get('.seek-tip').text()).toBe('1:31')
    expect(audio.element.currentTime).toBe(0)
    await seek.trigger('change')
    expect(audio.element.currentTime).toBe(91)
    expect(wrapper.find('.seek-tip').exists()).toBe(false)
    wrapper.unmount()
  })

  it('steps volume with the wheel, respects zoom and shows the percentage', async () => {
    const wrapper = mount(AudioPlayer, { props: { song: song(1, '/one') } })
    const control = wrapper.get('.volume-control')
    control.element.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, ctrlKey: true }))
    await flushPromises()
    expect(wrapper.get('audio').element.volume).toBe(1)
    control.element.dispatchEvent(new WheelEvent('wheel', { deltaY: 100 }))
    await flushPromises()
    expect(wrapper.get('audio').element.volume).toBe(.95)
    expect(wrapper.get('.volume-tip').text()).toBe('95%')
    control.element.dispatchEvent(new WheelEvent('wheel', { deltaY: -100 }))
    await flushPromises()
    expect(wrapper.get('audio').element.volume).toBe(1)
    wrapper.unmount()
  })

  it.each([true, false])('shares the audio and lyric seek in immersive mode (mini=%s)', async minimized => {
    const wrapper = mount(AudioPlayer, {
      props: { minimized, song: { ...song(1, '/one.mp3'), lyric: '[00:08.00]First' }, queue },
      global: { stubs: { teleport: true } },
    })
    const audio = wrapper.get('audio').element
    const dialog = wrapper.get('dialog').element as HTMLDialogElement
    dialog.showModal = () => { dialog.open = true }
    try {
      await wrapper.get(minimized ? '.mini-player .stage-open' : '.player-kicker .stage-open').trigger('click')
      expect(dialog.open).toBe(true)
      await wrapper.get('dialog select[aria-label="沉浸播放音质"]').setValue('exhigh')
      expect(wrapper.emitted('stageQuality')).toEqual([['exhigh']])
      const stageMode = () => wrapper.get('dialog .playback-mode')
      expect(wrapper.findAll('dialog .stage-mode')).toHaveLength(1)
      for (const name of ['单曲循环', '随机播放', '列表循环']) {
        await stageMode().trigger('click')
        const mode = stageMode()
        const original = wrapper.get(minimized ? '.mini-mode' : '.playback-options .playback-mode')
        expect(mode.attributes('aria-label')).toContain('播放模式：' + name)
        expect(mode.attributes('title')).toBe(original.attributes('title'))
        expect(mode.find('.repeat-one-mark').exists()).toBe(name === '单曲循环')
        expect(mode.classes('active')).toBe(name !== '列表循环')
      }
      await wrapper.get('dialog .lyric-line').trigger('click')
      expect(audio.currentTime).toBe(8)
      await wrapper.get('dialog [aria-label="下一首"]').trigger('click')
      expect(wrapper.emitted('selectTrack')?.[0]).toEqual([queue[1], false])
      await wrapper.get('dialog').trigger('close')
      expect(wrapper.find('.stage-main').exists()).toBe(false)
      expect(wrapper.get('audio').element).toBe(audio)
      expect(audio.pause).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })

  it.each([0.36, 1])('restores mute and the previous volume %s when reopened', async (level) => {
    const props = { song: song(1, '/one.mp3') }
    const first = mount(AudioPlayer, { props })
    await first.get('input[aria-label="音量"]').setValue(String(level))
    await first.get('[aria-label="静音"]').trigger('click')
    first.unmount()

    const reopened = mount(AudioPlayer, { props })
    const media = reopened.get('audio').element
    expect(media.muted).toBe(true)
    expect(media.volume).toBe(level)
    await reopened.get('[aria-label="取消静音"]').trigger('click')
    expect(media.muted).toBe(false)
    expect(media.volume).toBe(level)
    reopened.unmount()
  })

  it('restores the pre-drag volume from zero, including after reopening', async () => {
    const props = { song: song(1, '/one.mp3') }
    const first = mount(AudioPlayer, { props })
    const slider = first.get('.volume-slider')
    await slider.setValue('0.64')
    await slider.trigger('pointerdown')
    await slider.setValue('0.02')
    await slider.setValue('0')
    await slider.trigger('pointerup')
    expect(first.get('audio').element.volume).toBe(0)
    expect(first.get('.volume-toggle').attributes('aria-label')).toBe('取消静音')
    first.unmount()
    const reopened = mount(AudioPlayer, { props })
    expect(reopened.get('audio').element.volume).toBe(0)
    await reopened.get('[aria-label="取消静音"]').trigger('click')
    expect(reopened.get('audio').element.volume).toBe(0.64)
    expect(reopened.get('audio').element.muted).toBe(false)
    reopened.unmount()
  })

  it('restores a safe audible level from legacy zero-volume preferences', async () => {
    localStorage.setItem('ct_player_volume', JSON.stringify({ volume: 0, muted: true }))
    const wrapper = mount(AudioPlayer, { props: { song: song(1, '/one.mp3') } })
    await wrapper.get('[aria-label="取消静音"]').trigger('click')
    expect(wrapper.get('audio').element.volume).toBe(0.35)
    expect(wrapper.get('audio').element.muted).toBe(false)
    wrapper.unmount()
  })

  it('uses full volume when a saved preference is damaged', () => {
    localStorage.setItem('ct_player_volume', '{')
    const wrapper = mount(AudioPlayer, { props: { song: song(1, '/one.mp3') } })
    expect(wrapper.get('audio').element.volume).toBe(1)
    expect(wrapper.get('audio').element.muted).toBe(false)
    wrapper.unmount()
  })

  it('emits play when its play control is clicked', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => new Promise(() => {}))
    const wrapper = mount(AudioPlayer, { props: { song: song(1, '/one.mp3') } })

    await wrapper.get('[aria-label="播放"]').trigger('click')

    expect(wrapper.emitted('play')).toHaveLength(1)
    expect(wrapper.get('.record').classes()).toContain('is-spinning')
    expect(wrapper.find('[aria-label="暂停"]').exists()).toBe(true)
    expect(wrapper.get('.player-visualizer').attributes('data-state')).toBe('playing')
    expect(wrapper.findAll('.visualizer-bar')).toHaveLength(18)
    await wrapper.get('[aria-label="暂停"]').trigger('click')
    expect(wrapper.get('.player-visualizer').attributes('data-state')).toBe('paused')
    expect(wrapper.get('.player-visualizer').classes()).not.toContain('active')
    wrapper.unmount()
  })

  it('retries a CDN failure once without CORS and leaves unrelated hosts alone', async () => {
    vi.stubGlobal('AudioContext', class {})
    Object.defineProperty(HTMLMediaElement.prototype, 'captureStream', { configurable:true, value:vi.fn() })
    const wrapper = mount(AudioPlayer, { props: { song:song(1, 'https://m7.music.126.net/one.mp3') } })
    try {
      const media = wrapper.get('audio')
      expect(media.attributes('crossorigin')).toBe('anonymous')
      await media.trigger('error')
      const direct = wrapper.get('audio')
      expect(direct.element).not.toBe(media.element)
      expect(direct.attributes('crossorigin')).toBeUndefined()
      expect(wrapper.emitted('mediaFailure')).toBeUndefined()
      await direct.trigger('error')
      expect(wrapper.get('audio').element).toBe(direct.element)
      await wrapper.setProps({ song:song(2, 'https://music.126.net.example.org/two.mp3') })
      expect(wrapper.get('audio').attributes('crossorigin')).toBeUndefined()
      await wrapper.setProps({ song:song(3, 'https://m801.music.126.net/three.flac') })
      expect(wrapper.get('audio').attributes('crossorigin')).toBe('anonymous')
    } finally {
      wrapper.unmount()
      Reflect.deleteProperty(HTMLMediaElement.prototype, 'captureStream')
      vi.unstubAllGlobals()
    }
  })

  it('replays from zero and emits a seek in seconds', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    const wrapper = mount(AudioPlayer, { props: { song: song(1, '/one.mp3') } })
    const media = wrapper.get('audio').element as HTMLAudioElement
    media.currentTime = 20

    const replay = wrapper.get('button[title="从头重播"]')
    expect(replay.text()).toBe('重播')
    await replay.trigger('click')

    expect(media.currentTime).toBe(0)
    expect(play).toHaveBeenCalledOnce()
    expect(wrapper.emitted('seek')).toEqual([[0]])
    wrapper.unmount()
  })

  it('pauses the old audio element before a new song source is loaded', async () => {
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    const wrapper = mount(AudioPlayer, { props: { song: song(1, '/one.mp3') } })

    await wrapper.setProps({ song: song(2, '/two.mp3') })

    expect(pause).toHaveBeenCalled()
    expect((wrapper.element.querySelector('audio') as HTMLAudioElement).getAttribute('src')).toBe('/two.mp3')
  })

  it('resets playback when the same song is re-parsed with a refreshed URL', async () => {
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    const wrapper = mount(AudioPlayer, { props: { song: song(1, '/old.mp3') } })

    await wrapper.setProps({ song: song(1, '/refreshed.mp3') })

    expect(pause).toHaveBeenCalled()
    expect((wrapper.element.querySelector('audio') as HTMLAudioElement).getAttribute('src')).toBe('/refreshed.mp3')
  })

  it.each([true, false])('restores the clock after a quality change with playing=%s', async (playing) => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    const wrapper = mount(AudioPlayer, {
      props: { song: song(1, '/one.mp3'), preservePlaybackOnSourceChange: true },
    })
    if (playing) await wrapper.get('[aria-label="播放"]').trigger('click')
    wrapper.get('audio').element.currentTime = 24
    await wrapper.get('input[aria-label="音量"]').setValue('0.4')

    await wrapper.setProps({ song: song(1, '/one.flac') })
    const next = wrapper.get('audio')
    next.element.currentTime = 0
    Object.defineProperty(next.element, 'duration', { value: 160 })
    await next.trigger('loadedmetadata')

    expect(next.element.currentTime).toBe(24)
    expect(next.element.volume).toBe(0.4)
    expect(wrapper.emitted('timeUpdate')?.at(-1)).toEqual([24])
    expect(play).toHaveBeenCalledTimes(playing ? 2 : 0)
    wrapper.unmount()
  })

  it('leaves an unrelated Media Session alone when SMTC is disabled', () => {
    const session = { metadata: { title: 'External media' }, setActionHandler: vi.fn() }
    Object.defineProperty(navigator, 'mediaSession', { configurable: true, value: session })
    const wrapper = mount(AudioPlayer, { props: { song: song(1, '/one.mp3'), smtc: false } })

    wrapper.unmount()

    expect(session.setActionHandler).not.toHaveBeenCalled()
    expect(session.metadata).toEqual({ title: 'External media' })
  })

  it('shows the preview length when the upstream marks an audio URL as a trial', () => {
    const wrapper = mount(AudioPlayer, {
      props: { song: { ...song(1, '/preview.mp3'), is_trial: true, trial_duration: 30.04 } },
    })

    expect(wrapper.text()).toContain('试听 0:30')
  })

  it('keeps the volume fill in sync with the slider and mute state', async () => {
    const wrapper = mount(AudioPlayer, { props: { song: song(1, '/one.mp3') } })
    const volume = wrapper.get<HTMLInputElement>('input[aria-label="音量"]')
    const audio = wrapper.get('audio').element as HTMLAudioElement
    const fill = () => volume.element.style.getPropertyValue('--seek-fill')

    expect(fill()).toBe('100%')
    await volume.setValue('0.42')
    expect(audio.volume).toBe(0.42)
    expect(fill()).toBe('42%')

    await wrapper.get('[aria-label="静音"]').trigger('click')
    expect(audio.muted).toBe(true)
    expect(volume.element.valueAsNumber).toBe(0)
    expect(fill()).toBe('0%')

    await wrapper.get('[aria-label="取消静音"]').trigger('click')
    expect(audio.muted).toBe(false)
    expect(volume.element.valueAsNumber).toBe(0.42)
    expect(fill()).toBe('42%')
    wrapper.unmount()
  })

  it('explains when the browser cannot play a Vivid AV3A source', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockRejectedValue(new DOMException('Unsupported source', 'NotSupportedError'))
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('')
    const wrapper = mount(AudioPlayer, {
      props: { song: { ...song(1, '/vivid.mp4'), level: 'vivid', type: 'av3a' } },
    })

    await wrapper.get('[aria-label="播放"]').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('浏览器不支持臻音全景声（AV3A）在线播放')
    expect(wrapper.text()).toContain('下载该音质')
    expect(wrapper.text()).not.toContain('请点击播放按钮重试')
  })

  it('offers a direct retry after playback fails and clears the error while retrying', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play')
      .mockRejectedValueOnce(new DOMException('Network error', 'NotSupportedError'))
      .mockResolvedValueOnce(undefined)
    const wrapper = mount(AudioPlayer, { props: { song: song(1, '/one.mp3') } })

    await wrapper.get('[aria-label="播放"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toContain('播放失败')
    await wrapper.get('[aria-label="重试播放"]').trigger('click')
    await flushPromises()

    expect(play).toHaveBeenCalledTimes(2)
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('reloads even an identical recovered URL and resumes at the interrupted position', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    const track = song(1, '/same.mp3')
    const wrapper = mount(AudioPlayer, { props: { song: track } })
    const media = wrapper.get('audio')
    media.element.currentTime = 148
    await media.trigger('timeupdate')
    await media.trigger('error')
    await wrapper.get('.player-retry').trigger('click')
    expect(wrapper.emitted('recover')).toEqual([[148]])
    await wrapper.setProps({ song: { ...track, playbackRecovery: { position: 148, revision: 1 } } })
    const replacement = wrapper.get('audio')
    expect(replacement.element).not.toBe(media.element)
    Object.defineProperty(replacement.element, 'duration', { value: 232 })
    await replacement.trigger('loadedmetadata')
    expect(replacement.element.currentTime).toBe(148)
    expect(play).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it('selects the next real queue track from the player controls', async () => {
    const wrapper = mount(AudioPlayer, { props: { song: song(1, '/one.mp3'), queue } })

    await wrapper.get('[aria-label="下一首"]').trigger('click')

    expect(wrapper.emitted('selectTrack')?.[0]).toEqual([queue[1], false])
  })

  it('keeps shuffle and loop mutually exclusive with keyboard shortcuts', async () => {
    const wrapper = mount(AudioPlayer, { props: { song: song(1, '/one'), queue } })
    try {
      for (const [key, name] of [['s', '随机播放'], ['l', '列表循环'], ['s', '随机播放']]) {
        document.dispatchEvent(new KeyboardEvent('keydown', { key }))
        await flushPromises()
        expect(wrapper.get('.playback-options .playback-mode').text()).toBe(name)
        const state = wrapper.vm.snapshot()
        expect(state.loop).toBe(key === 'l' ? 'all' : 'off')
        expect(state.shuffle).toHaveLength(key === 's' ? queue.length : 0)
      }
    } finally { wrapper.unmount() }
  })

  it('keeps the same mode across detail and mini controls', async () => {
    const wrapper = mount(AudioPlayer, { props: { song: song(1, '/one.mp3'), queue },
      global: { stubs: { teleport: true } } })
    try {
      const mode = wrapper.get('.playback-options .playback-mode')
      expect(mode.text()).toBe('列表循环')
      for (const name of ['单曲循环', '随机播放']) {
        await mode.trigger('click')
        expect(mode.text()).toBe(name)
        expect(mode.find('.repeat-one-mark').exists()).toBe(name === '单曲循环')
      }
      await wrapper.setProps({ minimized: true })
      expect(wrapper.get('.mini-mode').attributes('title')).toContain('播放模式：随机播放')
      await wrapper.get('.mini-mode').trigger('click')
      await wrapper.setProps({ minimized: false })
      expect(wrapper.get('.playback-options .playback-mode').text()).toBe('列表循环')
    } finally { wrapper.unmount() }
  })

  it('enables single-song repeat immediately when there is no queue', async () => {
    const wrapper = mount(AudioPlayer, { props: { song: song(1, '/one.mp3') } })
    const mode = wrapper.get('.playback-options .playback-mode')
    await mode.trigger('click')
    expect(mode.text()).toBe('单曲循环')
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    await wrapper.get('audio').trigger('ended')
    expect(wrapper.emitted('seek')?.at(-1)).toEqual([0])
    await mode.trigger('click')
    expect(mode.text()).toBe('列表循环')
    wrapper.unmount()
  })

  it('samples the media clock every 20ms while playing and stops on pause', async () => {
    vi.useFakeTimers()
    const wrapper = mount(AudioPlayer, { props: { song: song(1, '/one.mp3') } })
    const element = wrapper.get('audio').element as HTMLAudioElement
    Object.defineProperty(element, 'paused', { configurable: true, value: false })
    await wrapper.get('audio').trigger('play')

    element.currentTime = 1.02
    await vi.advanceTimersByTimeAsync(20)
    expect(wrapper.emitted('timeUpdate')?.at(-1)).toEqual([1.02])

    element.currentTime = 1.04
    await vi.advanceTimersByTimeAsync(20)
    expect(wrapper.emitted('timeUpdate')?.at(-1)).toEqual([1.04])

    Object.defineProperty(element, 'paused', { configurable: true, value: true })
    await wrapper.get('audio').trigger('pause')
    const count = wrapper.emitted('timeUpdate')?.length
    await vi.advanceTimersByTimeAsync(100)
    expect(wrapper.emitted('timeUpdate')).toHaveLength(count!)
    wrapper.unmount()
  })

  it('updates lyrics immediately after a native seek while paused', async () => {
    const wrapper = mount(AudioPlayer, { props: { song: song(1, '/one.mp3') } })
    const element = wrapper.get('audio').element as HTMLAudioElement
    element.currentTime = 42.36

    await wrapper.get('audio').trigger('seeked')

    expect(wrapper.emitted('timeUpdate')?.at(-1)).toEqual([42.36])
    wrapper.unmount()
  })
})

it('advances from the pending selection and skips failed tracks', async () => {
  const last = {id:4,name:'Last'}
  const wrapper = mount(AudioPlayer, {props:{song:song(1,'/one'), pendingId:2,queue:[...queue,{id:3,name:'Skip',failed:true},last]}})
  try {
    await wrapper.get('[aria-label="下一首"]').trigger('click')
    expect(wrapper.emitted('selectTrack')?.[0]).toEqual([last,false])
  } finally { wrapper.unmount() }
})
