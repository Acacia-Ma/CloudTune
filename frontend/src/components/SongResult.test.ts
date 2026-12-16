import { downloadPermission } from '../utils/downloadPermission'
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import SongResult from './SongResult.vue'
import type { SongDetails } from '../types/music'

const plainSong: SongDetails = {
  id: 1, name: 'Song', ar_name: 'Artist', al_name: 'Album', pic: '',
  level: 'lossless', url: '/song.mp3', size: '4 MB',
  lyric: 'Plain lyric without timestamps', tlyric: '', yrc: '',
}
const queue = [
  { id: 1, name: 'Song', artists: 'Artist', album: 'Album' },
  { id: 2, name: 'Second', artists: 'Second Artist', album: 'Second Album' },
]

describe('SongResult', () => {
  it.each([false, true])('keeps only lyric saving without audio access (mobile=%s)', async mobileLayout => {
    const wrapper = mount(SongResult, {
      props: { song: plainSong, mobileLayout },
      global: { provide: { [downloadPermission]: false } },
    })
    expect(wrapper.find('.song-download').exists()).toBe(false)
    expect(wrapper.text()).not.toMatch(/管理员开通|下载音频|下载歌曲|下载音质|ZIP/)
    await wrapper.get('[aria-label="下载歌词"]').trigger('click')
    expect(wrapper.emitted('downloadLyrics')).toHaveLength(1)
    expect(wrapper.emitted('download')).toBeUndefined()
    wrapper.unmount()
  })

  it.each([false, true])('animates only during an audio transfer (mobile=%s)', async mobileLayout => {
    const wrapper = mount(SongResult, { props: { song: plainSong, mobileLayout } })
    await wrapper.setProps({ audioState: { kind: 'pending', progress: { label: '写入元数据' } } })
    const button = wrapper.get('.song-download')
    expect(button.text()).toContain('下载中')
    expect(button.attributes('disabled')).toBeDefined()
    expect(button.find('.transfer-arrow').exists()).toBe(true)
    expect(button.find('.transfer-fill').exists()).toBe(false)
    await wrapper.setProps({ audioState: { kind: 'pending', progress: { label: '接收文件', percent: 70 } } })
    expect(button.get('.transfer-fill').attributes('style')).toContain('scaleX(0.7)')
    for (const kind of ['error', 'started'] as const) {
      await wrapper.setProps({ audioState: { kind } })
      expect(wrapper.find('.transfer-arrow').exists()).toBe(false)
      expect(wrapper.get('.song-download').attributes('disabled')).toBeUndefined()
    }
    wrapper.unmount()
  })

  it('opens file details on desktop for each track and keeps them folded on mobile', async () => {
    const wrapper = mount(SongResult, { props: { song: plainSong } })
    const details = () => wrapper.get<HTMLDetailsElement>('details.file-specs').element
    expect(details().open).toBe(true)
    details().open = false
    await wrapper.setProps({ song: { ...plainSong, size: '6 MB' } })
    expect(details().open).toBe(false)
    await wrapper.setProps({ song: { ...plainSong, id: 2 } })
    expect(details().open).toBe(true)
    await wrapper.setProps({ mobileLayout: true })
    expect(wrapper.get<HTMLDetailsElement>('details.file-details').element.open).toBe(false)
    wrapper.unmount()
  })

  it('keeps plain-text lyrics visible when the response has no timed rows', () => {
    const wrapper = mount(SongResult, { props: { song: plainSong } })

    expect(wrapper.text()).toContain('Plain lyric without timestamps')
    expect(wrapper.get('[aria-label="下载歌词"]').text()).toContain('TXT')
    expect(wrapper.find('.listen-app-shell [aria-label="同步歌词"]').exists()).toBe(true)
    expect(wrapper.find('.lyrics-section').exists()).toBe(false)
    expect(wrapper.find('audio[controls]').exists()).toBe(false)
  })

  it('preserves the song download and back events', async () => {
    const wrapper = mount(SongResult, {
      props: { song: plainSong, showBack: true },
    })

    await wrapper.get('.song-download').trigger('click')
    await wrapper.get('.back-to-tracks').trigger('click')

    expect(wrapper.emitted('download')?.[0]).toEqual([plainSong])
    expect(wrapper.emitted('back')).toEqual([[]])
  })

  it('keeps an unavailable source explanation inside the player', () => {
    const wrapper = mount(SongResult, {
      props: { song: { ...plainSong, url: '', size: '暂无可用音源' } },
    })

    expect(wrapper.text()).toContain('网易云当前未返回可播放音源')
    expect(wrapper.text()).not.toContain('当前音质没有可播放的音频链接')
  })

  it('moves the resolved quality and size next to download when AV3A playback is unsupported', async () => {
    const canPlayType = vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('')
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    const load = vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
    const vividSong = { ...plainSong, level: 'vivid', type: 'av3a', url: '/song.mp4', size: '29.80MB' }
    const wrapper = mount(SongResult, { props: { song: vividSong } })

    await wrapper.get('audio').trigger('error')

    await wrapper.get('.player-retry').trigger('click')
    expect(wrapper.emitted('selectQuality')).toEqual([['standard']])
    const specs = wrapper.get('[aria-label="下载音频规格"]')
    expect(specs.text()).toContain('臻音全景声')
    expect(specs.text()).toContain('约 29.80 MB')
    expect(wrapper.get('.song-metadata').text()).not.toContain('29.80')
    expect(wrapper.find('[aria-label="重试播放"]').exists()).toBe(false)
    await wrapper.get('.song-download').trigger('click')
    expect(wrapper.emitted('download')?.[0]).toEqual([vividSong])

    await wrapper.setProps({ song: plainSong })
    await wrapper.get('audio').trigger('error')
    expect(wrapper.find('[aria-label="下载音频规格"]').exists()).toBe(false)
    expect(wrapper.get('.song-metadata').text()).toContain('4 MB')
    expect(wrapper.get('.player-retry').text()).toContain('重新获取并续播')
    await wrapper.get('.player-retry').trigger('click')
    expect(wrapper.emitted('recover')).toEqual([[0]])
    wrapper.unmount()
    canPlayType.mockRestore()
    pause.mockRestore()
    load.mockRestore()
  })

  it('shows the real queue and emits the selected track', async () => {
    const wrapper = mount(SongResult, { props: { song: plainSong, queue } })

    expect(wrapper.get('.listen-app-shell').classes()).toContain('has-queue')
    expect(wrapper.get('[aria-label="播放队列歌曲：Song"]').attributes('aria-pressed')).toBe('true')
    await wrapper.get('[aria-label="播放队列歌曲：Second"]').trigger('click')

    expect(wrapper.emitted('selectTrack')?.[0]).toEqual([queue[1], true])
    await wrapper.get('audio').trigger('play')
    await wrapper.get('[aria-label="播放队列歌曲：Second"]').trigger('click')
    expect(wrapper.emitted('selectTrack')?.[1]).toEqual([queue[1], true])
  })

  it('moves to the next queue track from the player controls', async () => {
    const wrapper = mount(SongResult, { props: { song: plainSong, queue } })

    await wrapper.get('[aria-label="下一首"]').trigger('click')

    expect(wrapper.emitted('selectTrack')?.[0]).toEqual([queue[1], false])
  })

  it('seeks the audio and forwards a lyric click once', async () => {
    const song = { ...plainSong, lyric: '[00:05.20]first line' }
    const wrapper = mount(SongResult, { props: { song } })

    await wrapper.get('[data-lyric-index="0"]').trigger('click')

    expect(wrapper.emitted('seek')).toEqual([[5.2]])
  })

  it('clears the active lyric time when song identity changes', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
    const first = { ...plainSong, lyric: '[00:01.00]first line' }
    const wrapper = mount(SongResult, { props: { song: first } })
    const audio = wrapper.get('audio').element as HTMLAudioElement
    Object.defineProperty(audio, 'currentTime', { configurable: true, value: 3.5 })
    await wrapper.get('audio').trigger('timeupdate')
    expect(wrapper.get('[data-lyric-index="0"]').attributes('aria-current')).toBe('true')

    await wrapper.setProps({
      song: { ...plainSong, id: 2, name: 'Next song', lyric: '[00:02.00]next line' },
    })

    expect(wrapper.get('[data-lyric-index="0"]').attributes('aria-current')).toBeUndefined()
    vi.restoreAllMocks()
  })
})
