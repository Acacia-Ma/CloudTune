import { DOMWrapper, flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { message } from 'ant-design-vue'
import App from './App.vue'
import { downloadSong, downloadSongWithFilename, getArtist, getArtistRadio, getSongSource, getToplists, parseCollection, parseSong, searchMusic } from './api/music'
import { DEFAULT_PREFERENCES } from './utils/preferences'
import { chooseQuality } from './test/select'

vi.mock('./api/music', () => ({
  searchMusic: vi.fn(),
  parseSong: vi.fn(),
  getSongSource: vi.fn(),
  parseCollection: vi.fn(),
  getArtist: vi.fn(),
  getArtistRadio: vi.fn().mockResolvedValue(null),
  getToplists: vi.fn(),
  downloadSong: vi.fn(),
  downloadSongWithFilename: vi.fn(),
}))

afterEach(() => {
  message.destroy()
  vi.useRealTimers()
  vi.clearAllMocks()
  localStorage.clear()
  sessionStorage.clear()
  document.body.replaceChildren()
  document.documentElement.removeAttribute('data-theme')
})

const downloadProps = { account: { username: 'local', admin: false, canDownload: true } }

describe('App music workflow', () => {
  it('hides audio downloads while keeping search available for an ungranted member', async () => {
    vi.mocked(searchMusic).mockResolvedValueOnce([{ id: 9, name: 'Song Nine' }])
    const wrapper = mount(App, { props: { account: { username: 'listener', admin: false } } })
    expect(wrapper.find('[data-mode="download"]').exists()).toBe(false)
    expect(wrapper.find('.task-trigger').exists()).toBe(false)
    await wrapper.get('[data-mode="search"]').trigger('click')
    await wrapper.get('input[aria-label="搜索或解析内容"]').setValue('Song Nine')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.text()).toContain('Song Nine')
    expect(wrapper.find('.batch-download-button').exists()).toBe(false)
    expect(wrapper.find('[aria-label="下载音频：Song Nine"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('keeps single-song ZIP off by default', () => {
    expect(DEFAULT_PREFERENCES.zipPack).toBe(false)
  })

  it('retries standard only for the failed song and stops after three unavailable tracks', async () => {
    localStorage.setItem('ct_settings', JSON.stringify({ ...DEFAULT_PREFERENCES, quality: 'lossless' }))
    const tracks = [1,2,3,4,5,6].map(id => ({ id, name: 'Song ' + id }))
    vi.mocked(searchMusic).mockResolvedValueOnce(tracks)
    vi.mocked(getArtistRadio).mockResolvedValueOnce({ title: 'Artist', tracks })
    vi.mocked(parseSong).mockImplementation(async (id, level) => ({
      id: Number(id), name: 'Song ' + id, ar_name: 'Artist', al_name: '', pic: '', level,
      url: id === '1' || (id === '2' && level === 'standard') ? '/' + id + '.mp3' : '',
      size: '4 MB', lyric: '', tlyric: '', yrc: '',
    }))
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
    const wrapper = mount(App, { attachTo: document.body })
    try {
      await wrapper.get('.query-input input').setValue('Artist')
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      await wrapper.get('.preview-track').trigger('click')
      await flushPromises()
      await wrapper.get('audio').trigger('ended')
      await flushPromises()
      expect(vi.mocked(parseSong).mock.calls.slice(-2)).toEqual([['2','lossless'],['2','standard']])
      await wrapper.get('audio').trigger('ended')
      await flushPromises()
      expect(vi.mocked(parseSong).mock.calls.slice(3)).toEqual([
        ['3','lossless'],['3','standard'],['4','lossless'],['4','standard'],['5','lossless'],['5','standard'],
      ])
    } finally {
      wrapper.unmount()
      play.mockRestore()
    }
  })

  it('retries recommendations, filters alternate versions and switches only the active queue', async () => {
    vi.mocked(searchMusic).mockResolvedValueOnce([{ id: 1, name: 'First' }, { id: 2, name: 'Result' }])
    vi.mocked(getArtistRadio).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({
      title: 'Artist', tracks: [{ id: 3, name: 'First - Live' }, { id: 4, name: 'New' }],
    })
    vi.mocked(parseSong).mockResolvedValueOnce({
      id: 1, name: 'First', ar_name: 'Artist', al_name: '', pic: '', level: 'standard',
      url: '/1.mp3', size: '4 MB', lyric: '', tlyric: '', yrc: '',
    })
    const wrapper = mount(App)
    try {
      await wrapper.get('.query-input input').setValue('Artist')
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      await wrapper.get('#track-title-1').trigger('click')
      await flushPromises()
      await wrapper.get('.listen-queue .retry').trigger('click')
      await flushPromises()
      const titles = () => wrapper.findAll('.listen-queue-copy strong').map(row => row.text())
      expect(titles()).toEqual(['First', 'New'])
      await wrapper.get('.listen-queue button.source').trigger('click')
      await wrapper.get('.listen-queue .options button:nth-of-type(2)').trigger('click')
      expect(titles()).toEqual(['First', 'Result'])
      await wrapper.get('.listen-queue button.source').trigger('click')
      await wrapper.get('.listen-queue .options button:nth-of-type(3)').trigger('click')
      expect(titles()).toEqual(['First', 'Result'])
      expect(wrapper.get('.listen-queue').text()).toContain('仅当前队列')
    } finally { wrapper.unmount() }
  })

  it('changes immersive quality on the playing session while another song is open', async () => {
    vi.mocked(searchMusic).mockResolvedValueOnce([{ id: 1, name: 'First' }, { id: 2, name: 'Other' }])
    vi.mocked(parseSong).mockImplementation(async id => ({
      id: Number(id), name: 'Track ' + id, ar_name: 'Artist', al_name: '', pic: '', level: 'standard',
      url: '/' + id + '.mp3', size: '4 MB', lyric: '', tlyric: '', yrc: '',
    }))
    vi.mocked(getSongSource).mockResolvedValueOnce({ level: 'exhigh', url: '/better.mp3', size_formatted: '7 MB' })
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
    const wrapper = mount(App, { attachTo: document.body })
    try {
      await wrapper.get('.query-input input').setValue('Artist')
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      await wrapper.get('.preview-track').trigger('click')
      await flushPromises()
      await wrapper.get('#track-title-2').trigger('click')
      await flushPromises()
      const dialog = document.querySelector<HTMLDialogElement>('dialog.listening-stage')!
      dialog.showModal = () => { dialog.open = true }
      await new DOMWrapper(document.querySelector('.mini-cover')!).trigger('click')
      await new DOMWrapper(dialog.querySelector('select')!).setValue('exhigh')
      await flushPromises()
      expect(getSongSource).toHaveBeenCalledWith(1, 'exhigh')
      expect(wrapper.get('.current-detail audio').attributes('src')).toBe('/2.mp3')
      expect(wrapper.get('audio').attributes('src')).toBe('/better.mp3')
    } finally { wrapper.unmount(); play.mockRestore() }
  })

  it('keeps manual edits when recommendations arrive late', async () => {
    let finish!: (value: { title: string; tracks: { id: number; name: string }[] }) => void
    vi.mocked(getArtistRadio).mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    vi.mocked(searchMusic).mockResolvedValueOnce([{ id: 1, name: 'First' }, { id: 2, name: 'Manual' }])
    vi.mocked(parseSong).mockResolvedValueOnce({
      id: 1, name: 'First', ar_name: 'Artist', al_name: '', pic: '', level: 'standard',
      url: '/1.mp3', size: '4 MB', lyric: '', tlyric: '', yrc: '',
    })
    const wrapper = mount(App, { attachTo: document.body })
    await wrapper.get('.query-input input').setValue('First')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    await wrapper.get('.preview-track').trigger('click')
    await flushPromises()
    wrapper.getComponent({ name: 'TrackList' }).vm.$emit('enqueue', { action: 'next', track: { id: 2, name: 'Manual' } })
    finish({ title: 'Artist', tracks: [{ id: 3, name: 'Late' }] })
    await flushPromises()
    await wrapper.get('#track-title-1').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('.listen-queue-copy strong').map(row => row.text())).toEqual(['First', 'Manual', 'Late'])
    await wrapper.get('.listen-queue').trigger('keydown', { key:'z', ctrlKey:true })
    expect(wrapper.findAll('.listen-queue-copy strong').map(row => row.text())).toEqual(['First', 'Late'])
    wrapper.unmount()
  })

  it('retains queue edits and undo when tapping the playing collection track again', async () => {
    const tracks = [{ id:9,name:'First' },{ id:7,name:'Second' },{ id:3,name:'Third' }]
    vi.mocked(parseCollection).mockResolvedValueOnce({title:'Collection',tracks})
    vi.mocked(parseSong).mockResolvedValueOnce({
      id:9,name:'First',ar_name:'Artist',al_name:'',pic:'',level:'standard',
      url:'/9.mp3',size:'4 MB',lyric:'',tlyric:'',yrc:'',
    })
    const wrapper=mount(App)
    try {
      await wrapper.get('[data-mode="playlist"]').trigger('click')
      await wrapper.get('.query-input input').setValue('42')
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      const list = wrapper.getComponent({name:'TrackList'})
      list.vm.$emit('preview',tracks[0])
      await flushPromises()
      const player = wrapper.getComponent({name:'SongResult'})
      player.vm.$emit('editQueue',{action:'remove',track:tracks[1]})
      await flushPromises()
      list.vm.$emit('preview',tracks[0])
      await flushPromises()
      expect(player.props('queue')).toMatchObject([{id:9},{id:3}])
      player.vm.$emit('undo')
      await flushPromises()
      expect(player.props('queue')).toMatchObject(tracks)
      expect(parseSong).toHaveBeenCalledTimes(1)
    } finally { wrapper.unmount() }
  })

  it.each(['playlist', 'album'])('keeps %s order without artist recommendations', async mode => {
    const tracks = [{ id: 9, name: 'First' }, { id: 7, name: 'Second' }, { id: 3, name: 'Third' }]
    vi.mocked(parseCollection).mockResolvedValueOnce({ title: 'Collection', tracks })
    vi.mocked(parseSong).mockResolvedValueOnce({
      id: 7, name: 'Second', ar_name: 'Artist', al_name: '', pic: '', level: 'standard',
      url: '/7.mp3', size: '4 MB', lyric: '', tlyric: '', yrc: '',
    })
    const wrapper = mount(App)
    await wrapper.get('[data-mode="' + mode + '"]').trigger('click')
    await wrapper.get('.query-input input').setValue('42')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    await wrapper.get('#track-title-7').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('.listen-queue-copy strong').map(row => row.text())).toEqual(tracks.map(t => t.name))
    expect(getArtistRadio).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it.each([9,3])('only cancels a pending track when that target is removed (%i)', async removed => {
    const tracks = [{id:9,name:'First'}, {id:7,name:'Second'}, {id:3,name:'Third'}]
    const original = {id:7,name:'Second',ar_name:'Artist',al_name:'',pic:'',level:'standard',url:'/7.mp3',size:'',lyric:'',tlyric:'',yrc:''}
    vi.mocked(parseCollection).mockResolvedValueOnce({title:'Collection',tracks})
    vi.mocked(parseSong).mockResolvedValueOnce(original)
    const wrapper = mount(App)
    try {
      await wrapper.get('[data-mode="album"]').trigger('click')
      await wrapper.get('.query-input input').setValue('42')
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      await wrapper.get('#track-title-7').trigger('click')
      await flushPromises()
      let finish!: () => void
      vi.mocked(parseSong).mockImplementationOnce(() => new Promise(resolve => {
        finish = () => resolve({...original,id:3,name:'Third',url:'/3.mp3'})
      }))
      await wrapper.get('[aria-label="下一首"]').trigger('click')
      await flushPromises()
      await wrapper.get('.queue-item[data-id="'+removed+'"] .quick button:last-child').trigger('click')
      finish()
      await flushPromises()
      expect(wrapper.get('audio').attributes('src')).toBe(removed === 3 ? '/7.mp3' : '/3.mp3')
    } finally { wrapper.unmount() }
  })

  it('keeps playback and the original queue while browsing, then releases audio on close', async () => {
    vi.mocked(getArtistRadio).mockResolvedValueOnce({ title: 'Artist', tracks: [{ id: 2, name: 'Second' }] })
    vi.mocked(searchMusic).mockResolvedValue([{ id: 1, name: 'First' }, { id: 2, name: 'Second' }])
    vi.mocked(parseSong).mockImplementation(async id => ({
      id: Number(id), name: 'Track ' + id, ar_name: 'Artist', al_name: '', pic: '', level: 'standard',
      url: '/' + id + '.mp3', size: '4 MB', lyric: '', tlyric: '', yrc: '',
    }))
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    const load = vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
    const wrapper = mount(App, { attachTo: document.body })
    const mini = () => new DOMWrapper(document.querySelector('.mini-player') as HTMLElement)
    try {
      await wrapper.get('.query-input input').setValue('First')
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      await wrapper.get('.preview-track').trigger('click')
      await flushPromises()
      expect(document.title).toBe('▶ Track 1 - Artist')
      const original = wrapper.get('audio').element as HTMLAudioElement
      original.currentTime = 24
      expect(mini().text()).toContain('Track 1')
      await wrapper.get('#track-title-1').trigger('click')
      expect(document.querySelector('.mini-player')).toBeNull()
      await wrapper.get('.back-to-tracks').trigger('click')
      await wrapper.get('#track-title-2').trigger('click')
      await flushPromises()
      expect(mini().text()).toContain('Track 1')
      expect(wrapper.get('.current-detail').text()).toContain('Track 2')
      expect(pause).not.toHaveBeenCalled()
      await wrapper.get('[aria-label="偏好设置"]').trigger('click')
      await wrapper.get('.brand-mark').trigger('click')
      expect(wrapper.get('audio').element).toBe(original)
      expect(original.currentTime).toBe(24)
      expect(play).toHaveBeenCalledTimes(1)
      await mini().get('[aria-label="下一首"]').trigger('click')
      await flushPromises()
      expect(mini().text()).toContain('Track 2')
      expect(play).toHaveBeenCalledTimes(2)
      await mini().get('[aria-label="更多播放操作"]').trigger('click')
      await mini().get('[aria-label="停止并关闭播放器"]').trigger('click')
      expect(wrapper.find('audio').exists()).toBe(false)
      expect(document.querySelector('.mini-player')).toBeNull()
      await flushPromises()
      const undo = document.querySelector<HTMLButtonElement>('.stop-recovery button')
      expect(undo?.textContent).toBe('撤销')
      undo?.click()
      await flushPromises()
      expect(mini().text()).toContain('Track 2')
      expect(play).toHaveBeenCalledTimes(2)
    } finally {
      wrapper.unmount()
      play.mockRestore()
      pause.mockRestore()
      load.mockRestore()
    }
  })

  it('detects collection links and continues the same submission in that mode', async () => {
    vi.mocked(parseCollection).mockResolvedValue({ title: 'Mix', tracks: [] })
    const wrapper = mount(App)
    await wrapper.get('.query-input input').setValue('https://music.163.com/playlist?id=42')
    await wrapper.find('form').trigger('submit')
    expect(parseCollection).toHaveBeenCalledWith('playlist', '42')
    expect(wrapper.find('.mode-option.active').text()).toBe('智能输入')
  })

  it('searches from the home input and retries only the failed track download', async () => {
    const track = { id: 12, name: '程艾影' }
    vi.mocked(searchMusic).mockResolvedValue([track])
    vi.mocked(downloadSongWithFilename).mockRejectedValue(new Error('连接超时'))
    const wrapper = mount(App, { props: downloadProps })
    await wrapper.get('.query-input input').setValue(track.name)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    await wrapper.get('[aria-label="下载音频：程艾影"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('.feedback-alert .ant-alert-message').text()).toBe('暂时连不上网易云音乐')
    expect(wrapper.get('.technical-details pre').text()).toBe('连接超时')
    expect(wrapper.get('.technical-details').element.hasAttribute('open')).toBe(false)
    await wrapper.get('.feedback-alert button').trigger('click')
    expect(searchMusic).toHaveBeenCalledTimes(1)
    expect(downloadSongWithFilename).toHaveBeenCalledTimes(2)
    wrapper.unmount()
  })

  it.each([false, true])('uses server audio with metadata disabled (ZIP %s)', async zipPack => {
    localStorage.setItem('ct_settings', JSON.stringify({ ...DEFAULT_PREFERENCES, metadata: false, zipPack }))
    const track = { id: 7, name: 'Blue Bird' }
    vi.mocked(searchMusic).mockResolvedValueOnce([track])
    vi.mocked(parseSong).mockResolvedValueOnce({ ...track, ar_name: 'Artist', al_name: '', pic: '', level: 'standard',
      url: 'https://audio.example/7.mp3', size: '4 MB', lyric: '', tlyric: '', yrc: '' })
    vi.mocked(downloadSongWithFilename).mockResolvedValueOnce({ blob: new Blob(['audio']), filename: 'Blue Bird.mp3' })
    vi.stubGlobal('fetch', vi.fn())
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:audio'), revokeObjectURL: vi.fn() }))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const wrapper = mount(App, { props: downloadProps })
    try {
      await wrapper.get('.query-input input').setValue(track.name)
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      await wrapper.get('.track-title').trigger('click')
      await flushPromises()
      await wrapper.get('.song-download').trigger('click')
      await flushPromises()
      expect(downloadSongWithFilename).toHaveBeenCalledWith(7, 'standard', ['none'], expect.any(Function), expect.any(Object))
      await vi.waitFor(() => expect(click).toHaveBeenCalledOnce())
      expect(vi.mocked(fetch).mock.calls.some(([url]) => url === 'https://audio.example/7.mp3')).toBe(false)
    } finally {
      wrapper.unmount()
      click.mockRestore()
    }
  })

  it.each(['list', 'detail'])('keeps the audio fallback message after ZIP failure in %s', async (entry) => {
    localStorage.setItem('ct_settings', JSON.stringify({ ...DEFAULT_PREFERENCES, zipPack: true }))
    const track = { id: 7, name: 'Blue Bird' }
    vi.mocked(searchMusic).mockResolvedValue([track])
    vi.mocked(parseSong).mockResolvedValue({ ...track, ar_name: 'Artist', al_name: '', pic: '', level: 'standard',
      url: '/audio', size: '4 MB', lyric: '', tlyric: '', yrc: '' })
    const blob = new Blob(['audio'], { type: 'audio/mpeg' })
    Object.defineProperty(blob, 'arrayBuffer', { value: vi.fn().mockRejectedValue(new Error('ZIP failed')) })
    vi.mocked(downloadSongWithFilename).mockResolvedValue({ blob, filename: 'Blue Bird.mp3' })
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:audio'), revokeObjectURL: vi.fn() }))
    const files: string[] = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      files.push(this.download)
    })
    const wrapper = mount(App, { props: downloadProps })
    await wrapper.get('.query-input input').setValue(track.name)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    if (entry === 'detail') {
      await wrapper.get('.track-title').trigger('click')
      await flushPromises()
    }
    const button = wrapper.get(entry === 'detail' ? '.song-download' : '[aria-label="下载 ZIP：Blue Bird"]')
    expect(button.text()).toBe('下载 ZIP')
    await button.trigger('click')
    await flushPromises()
    expect(files).toEqual(['Blue Bird.mp3'])
    expect(wrapper.get('.feedback-alert').text()).toContain('ZIP 打包失败，已改为下载音频：Blue Bird.mp3')
    wrapper.unmount()
    click.mockRestore()
  })

  it('parses a numeric album ID chosen in the home input', async () => {
    vi.mocked(parseCollection).mockResolvedValue({ title: 'Album', tracks: [] })
    const wrapper = mount(App)
    await wrapper.get('.query-input input').setValue('42')
    await wrapper.get('.id-choice select').setValue('album')
    await wrapper.get('form').trigger('submit')
    expect(parseCollection).toHaveBeenCalledWith('album', '42')
    wrapper.unmount()
  })

  it('loads official charts when the toplist mode is entered', async () => {
    vi.mocked(getToplists).mockResolvedValue([])
    const wrapper = mount(App)
    await wrapper.find('[data-mode="toplist"]').trigger('click')
    expect(getToplists).toHaveBeenCalledOnce()
  })

  it('downloads a pasted song ID or URL directly using the selected quality', async () => {
    vi.stubGlobal('URL', Object.assign(URL, {
      createObjectURL: vi.fn(() => 'blob:download'),
      revokeObjectURL: vi.fn(),
    }))
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    vi.mocked(downloadSongWithFilename).mockResolvedValue({
      blob: new Blob(['audio'], { type: 'audio/mpeg' }),
      filename: 'Song.mp3',
    })
    const wrapper = mount(App, { props: downloadProps })

    await wrapper.get('[data-mode="download"]').trigger('click')
    await wrapper.get('input[aria-label="搜索或解析内容"]').setValue('https://music.163.com/song?id=42')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(downloadSongWithFilename).toHaveBeenCalledWith(
      'https://music.163.com/song?id=42',
      DEFAULT_PREFERENCES.quality,
      DEFAULT_PREFERENCES.metaFields, expect.any(Function), expect.any(Object),
    )
    expect(wrapper.text()).toContain('已开始下载')
  })

  it('shows a centered search animation while searching instead of generic track skeleton rows', async () => {
    vi.mocked(searchMusic).mockReturnValue(new Promise(() => {}))
    const wrapper = mount(App)

    await wrapper.get('[data-mode="search"]').trigger('click')
    await wrapper.get('input[aria-label="搜索或解析内容"]').setValue('Blue Bird')
    await wrapper.get('form').trigger('submit')

    expect(wrapper.get('.search-loading-state').attributes('aria-busy')).toBe('true')
    expect(wrapper.get('.submit-button').text()).toContain('搜索中')
    expect(wrapper.find('.skeleton-track-row').exists()).toBe(false)
    wrapper.unmount()
  })

  it('shows the result skeleton while parsing instead of a left-aligned spinner', async () => {
    vi.useFakeTimers()
    vi.mocked(parseSong).mockReturnValue(new Promise(() => {}))
    const wrapper = mount(App)

    await wrapper.get('input[aria-label="搜索或解析内容"]').setValue('123')
    await wrapper.get('form').trigger('submit')

    expect(wrapper.get('.result-skeleton').attributes('hidden')).toBeDefined()
    await vi.advanceTimersByTimeAsync(120)
    expect(wrapper.get('.result-skeleton').attributes('hidden')).toBeUndefined()
    expect(wrapper.get('.result-skeleton').attributes('aria-busy')).toBe('true')
    expect(wrapper.find('.ant-spin').exists()).toBe(false)
    wrapper.unmount()
  })

  it('shows an auto-closing search hint without switching mode or submitting a search', async () => {
    vi.useFakeTimers()
    const wrapper = mount(App)
    const body = new DOMWrapper(document.body)

    await wrapper.get('[data-mode="single"]').trigger('click')
    await wrapper.get('input[aria-label="搜索或解析内容"]').setValue('程艾影')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(parseSong).not.toHaveBeenCalled()
    const hint = body.get('.workbench-input-hint')
    expect(hint.text()).toBe('单曲解析需要歌曲 ID 或链接，按歌名请用「搜索」。')
    expect(hint.find('button, a').exists()).toBe(false)
    await vi.advanceTimersByTimeAsync(2400)
    expect(body.find('.workbench-input-hint').exists()).toBe(true)
    await vi.advanceTimersByTimeAsync(500)
    expect(body.find('.workbench-input-hint').exists()).toBe(false)
    expect(wrapper.find('.track-list').exists()).toBe(false)
    expect(searchMusic).not.toHaveBeenCalled()
    expect(wrapper.get('.mode-option.active').text()).toBe('单曲')
    wrapper.unmount()
  })

  it.each([
    ['download', downloadSongWithFilename],
    ['playlist', parseCollection],
    ['album', parseCollection],
    ['artist', getArtist],
  ] as const)('%s mode directs a song title to search without calling its API', async (mode, request) => {
    const wrapper = mount(App, { props: downloadProps })
    const body = new DOMWrapper(document.body)

    await wrapper.get(`[data-mode="${mode}"]`).trigger('click')
    await wrapper.get('input[aria-label="搜索或解析内容"]').setValue('程艾影')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(body.get('.workbench-input-hint').text()).toContain('按歌名请用「搜索」')
    expect(request).not.toHaveBeenCalled()
    expect(searchMusic).not.toHaveBeenCalled()
    expect(wrapper.find(`.mode-option.active[data-mode="${mode}"]`).exists()).toBe(true)
    expect(wrapper.find('.feedback-alert').exists()).toBe(false)
    wrapper.unmount()
  })

  it('hides the official chart loading message after charts load', async () => {
    let finishLoading!: (charts: Awaited<ReturnType<typeof getToplists>>) => void
    vi.mocked(getToplists).mockReturnValue(new Promise((resolve) => { finishLoading = resolve }))
    const wrapper = mount(App)

    await wrapper.find('[data-mode="toplist"]').trigger('click')
    expect(wrapper.find('.toplist-prompt').exists()).toBe(true)

    finishLoading([{ id: 1, name: '飙升榜', updateFrequency: '每日更新', trackCount: 100, coverImgUrl: '' }])
    await flushPromises()

    expect(wrapper.find('.toplist-prompt').exists()).toBe(false)
    expect(wrapper.find('.chart-tile').exists()).toBe(true)
    wrapper.unmount()
  })

  it('does not let a stale toplist response replace a newer search result', async () => {
    let resolveToplists!: (charts: Awaited<ReturnType<typeof getToplists>>) => void
    vi.mocked(getToplists).mockReturnValue(new Promise((resolve) => { resolveToplists = resolve }))
    vi.mocked(searchMusic).mockResolvedValue([
      { id: 7, name: 'Blue Bird', artists: 'Ikimono-gakari', album: 'My song', picUrl: '' },
    ])
    const wrapper = mount(App)

    await wrapper.get('[data-mode="toplist"]').trigger('click')
    await wrapper.get('[data-mode="search"]').trigger('click')
    expect(wrapper.get('input[aria-label="搜索或解析内容"]').attributes('disabled')).toBeUndefined()
    await wrapper.get('input[aria-label="搜索或解析内容"]').setValue('Blue Bird')
    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeUndefined()
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.text()).toContain('Blue Bird')

    resolveToplists([{ id: 42, name: '飙升榜', coverImgUrl: '', updateFrequency: '每日更新', trackCount: 100 }])
    await flushPromises()

    expect(wrapper.text()).toContain('Blue Bird')
    expect(wrapper.find('.chart-tile').exists()).toBe(false)
    wrapper.unmount()
  })

  it('guides users to chart results when help starts in toplist mode', async () => {
    vi.mocked(getToplists).mockResolvedValue([
      { id: 42, name: '飙升榜', coverImgUrl: '', updateFrequency: '每日更新', trackCount: 100 },
    ])
    const wrapper = mount(App, { attachTo: document.body })
    const body = new DOMWrapper(document.body)

    await wrapper.get('[data-mode="toplist"]').trigger('click')
    await flushPromises()
    await wrapper.get('[aria-label="使用帮助"]').trigger('click')
    await body.get('[aria-label="下一步"]').trigger('click')
    await body.get('[aria-label="下一步"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('.charts-card').classes()).toContain('tour-spotlight')
    wrapper.unmount()
  })

  it('guides users to settings controls when help starts from settings', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const wrapper = mount(App, { attachTo: document.body })
    const body = new DOMWrapper(document.body)

    await wrapper.get('[aria-label="偏好设置"]').trigger('click')
    await wrapper.get('[aria-label="使用帮助"]').trigger('click')
    await body.get('[aria-label="下一步"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('.settings-view').classes()).toContain('tour-spotlight')
    wrapper.unmount()
  })

  it('previews the selected track instead of searching again, and cancels on a mode change', async () => {
    vi.useFakeTimers()
    vi.mocked(searchMusic).mockResolvedValue([{ id:7, name:'朵', artists:'赵雷', album:'无法长大', picUrl:'/cover.jpg' }])
    vi.mocked(parseSong).mockReturnValue(new Promise(() => {}))
    const wrapper = mount(App)
    try {
      await wrapper.get('.query-input input').setValue('朵')
      await wrapper.get('form').trigger('submit')
      await wrapper.get('#track-title-7').trigger('click')
      expect(wrapper.find('.search-loading-state').exists()).toBe(false)
      expect(wrapper.get('.submit-button').text()).toContain('解析中')
      expect(wrapper.find('.song-loading').exists()).toBe(false)
      await vi.advanceTimersByTimeAsync(120)
      const card = wrapper.get('.song-loading')
      expect(card.text()).toContain('赵雷 · 无法长大')
      expect(card.text()).toContain('正在解析标准音质')
      expect(card.get('.loading-sleeve').attributes('src')).toBe('/cover.jpg')
      expect(card.find('.vinyl-disc').exists()).toBe(true)
      expect(card.find('audio').exists()).toBe(false)
      expect(searchMusic).toHaveBeenCalledTimes(1)
      expect(parseSong).toHaveBeenCalledWith('7', 'standard')
      await wrapper.get('[data-mode="album"]').trigger('click')
      expect(wrapper.find('.song-loading').exists()).toBe(false)
      expect(wrapper.find('.search-loading-state').exists()).toBe(false)
    } finally { wrapper.unmount() }
  })

  it('shows search results and loads a selected song', async () => {
    vi.mocked(searchMusic).mockResolvedValue([
      { id: 7, name: 'Blue Bird', artists: 'Ikimono-gakari', album: 'My song', picUrl: '' },
    ])
    vi.mocked(parseSong).mockResolvedValue({
      id: 7,
      name: 'Blue Bird',
      ar_name: 'Ikimono-gakari',
      al_name: 'My song',
      pic: '',
      level: 'lossless',
      url: 'https://audio.example/7.mp3',
      size: '4 MB',
      lyric: '[00:01.00]Fly',
      tlyric: '',
      yrc: '',
    })

    const wrapper = mount(App, { attachTo: document.body })
    await wrapper.find('[data-mode="search"]').trigger('click')
    const qualityField = wrapper.get('.quality-field')
    expect(qualityField.get('.ant-select-selection-item').text()).toBe('标准音质')
    await chooseQuality(qualityField, '极高音质')
    await wrapper.find('input[aria-label="搜索或解析内容"]').setValue('Blue Bird')
    await wrapper.find('form').trigger('submit')

    expect(searchMusic).toHaveBeenCalledWith('Blue Bird', 30)
    expect(wrapper.text()).toContain('Blue Bird')

    await wrapper.find('button[aria-label="查看歌曲详情"]').trigger('click')

    expect(parseSong).toHaveBeenCalledWith('7', 'exhigh')
    expect(wrapper.find('.song-result').exists()).toBe(true)
    expect(wrapper.text()).toContain('Fly')
    expect(wrapper.get('.back-to-tracks').text()).toContain('返回“Blue Bird”的搜索结果')
    await wrapper.get('.back-to-tracks').trigger('click')
    await flushPromises()
    expect(document.activeElement).toBe(wrapper.get('#track-title-7').element)
    expect(wrapper.get('.track-row').classes()).toContain('returned-track')
    wrapper.unmount()
  })

  it('uses the selected search quality when downloading a result', async () => {
    localStorage.setItem('ct_settings', JSON.stringify({ ...DEFAULT_PREFERENCES, quality: 'standard', metadata: true, zipPack: false }))
    vi.mocked(searchMusic).mockResolvedValue([
      { id: 9, name: 'Song Nine', artists: 'Artist Nine', album: 'Album', picUrl: '' },
    ])
    vi.mocked(downloadSongWithFilename).mockResolvedValue({ blob: new Blob(['audio'], { type: 'audio/mpeg' }), filename: 'song.mp3' })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const wrapper = mount(App, { props: downloadProps, attachTo: document.body })

    await wrapper.get('[data-mode="search"]').trigger('click')
    await chooseQuality(wrapper.get('.quality-field'), 'Hi-Res')
    await wrapper.get('input[aria-label="搜索或解析内容"]').setValue('Song Nine')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    await wrapper.get('button[aria-label="下载音频：Song Nine"]').trigger('click')

    expect(downloadSongWithFilename).toHaveBeenCalledWith(9, 'hires', DEFAULT_PREFERENCES.metaFields, expect.any(Function), expect.any(Object))
    wrapper.unmount()
  })

  it('switches the current song source while retaining its search and queue', async () => {
    vi.mocked(searchMusic).mockResolvedValue([
      { id: 9, name: '程艾影', artists: '赵雷', album: '署前街少年', picUrl: '' },
    ])
    vi.mocked(parseSong).mockResolvedValue({ id: 9, name: '程艾影', ar_name: '赵雷', al_name: '署前街少年', pic: '', level: 'standard', url: '/standard.mp3', size: '4 MB', lyric: '原歌词', tlyric: '', yrc: '' })
    vi.mocked(getSongSource).mockResolvedValue({ level: 'lossless', url: '/lossless.flac', size_formatted: '29 MB' })
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    const load = vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
    const wrapper = mount(App, { attachTo: document.body })

    await wrapper.get('[data-mode="search"]').trigger('click')
    await wrapper.get('input[aria-label="搜索或解析内容"]').setValue('程艾影')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    await wrapper.get('[aria-label="查看歌曲详情"]').trigger('click')
    await flushPromises()

    await chooseQuality(wrapper.get('.detail-quality'), '无损音质')
    await flushPromises()

    expect(parseSong).toHaveBeenCalledExactlyOnceWith('9', 'standard')
    expect(getSongSource).toHaveBeenCalledExactlyOnceWith(9, 'lossless')
    expect(searchMusic).toHaveBeenCalledOnce()
    expect(wrapper.get('.quality-tag').text()).toBe('无损音质')
    expect(wrapper.find('.quality-notice').exists()).toBe(false)
    expect(wrapper.get('.listen-queue').text()).toContain('程艾影')
    expect(wrapper.text()).toContain('原歌词')
    expect(wrapper.get('audio').attributes('src')).toBe('/lossless.flac')
    wrapper.unmount()
    pause.mockRestore()
    load.mockRestore()
  })

  it('shows the floating control after the header has scrolled away', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const scrollY = vi.spyOn(window, 'scrollY', 'get').mockReturnValue(0)
    const wrapper = mount(App)
    const header = wrapper.get('.app-topbar')
    const geometry = vi.spyOn(header.element, 'getBoundingClientRect').mockReturnValue({ bottom: 84 } as DOMRect)
    const backtop = '[aria-label="回到顶部"]'
    expect(wrapper.find(backtop).exists()).toBe(false)

    scrollY.mockReturnValue(100)
    geometry.mockReturnValue({ bottom: -16 } as DOMRect)
    window.dispatchEvent(new Event('scroll'))
    await flushPromises()
    await wrapper.get(backtop).trigger('click')
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' })

    scrollY.mockReturnValue(0)
    window.dispatchEvent(new Event('scroll'))
    await flushPromises()
    expect(wrapper.find(backtop).exists()).toBe(false)
    wrapper.unmount()
    scrollY.mockRestore()
    scrollTo.mockRestore()
  })

  it('reports a fallback to download-only AV3A while keeping the playable source', async () => {
    let finishEarlierRequest!: (value: Awaited<ReturnType<typeof getSongSource>>) => void
    vi.mocked(parseSong).mockResolvedValue({ id: 9, name: '程艾影', ar_name: '赵雷', al_name: '', pic: '', level: 'standard', url: '/standard.mp3', size: '4 MB', lyric: '', tlyric: '', yrc: '' })
    vi.mocked(getSongSource)
      .mockImplementationOnce(() => new Promise((resolve) => { finishEarlierRequest = resolve }))
      .mockResolvedValueOnce({ level: 'vivid', url: '/vivid.mp4', type: 'av3a', size_formatted: '79 MB' })
    vi.mocked(downloadSongWithFilename).mockResolvedValue({ blob: new Blob(['audio'], { type: 'audio/mp4' }), filename: 'test.m4a' })
    const canPlayType = vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('')
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    const load = vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
    const wrapper = mount(App, { props: downloadProps, attachTo: document.body })
    await wrapper.get('.query-input input').setValue('9')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    await chooseQuality(wrapper.get('.quality-field'), '无损音质')
    await chooseQuality(wrapper.get('.quality-field'), '杜比全景声')
    await flushPromises()
    finishEarlierRequest({ level: 'lossless', url: '/late.flac', size_formatted: '23 MB' })
    await flushPromises()

    expect(wrapper.get('audio').attributes('src')).toBe('/standard.mp3')
    expect(wrapper.get('.quality-notice').text()).toContain('所选「杜比全景声」未返回，已回退为「臻音全景声」')
    expect(wrapper.get('.quality-tag').text()).toBe('标准音质')
    expect(wrapper.get('.download-specs').text()).toContain('臻音全景声')
    expect(wrapper.get('.download-specs').text()).toContain('约 79 MB')
    await wrapper.get('.song-download').trigger('click')
    expect(downloadSongWithFilename).toHaveBeenCalledWith(9, 'vivid', DEFAULT_PREFERENCES.metaFields, expect.any(Function), expect.any(Object))
    await flushPromises()
    wrapper.unmount()
    canPlayType.mockRestore()
    pause.mockRestore()
    load.mockRestore()
  })

  it('reports a playable fallback on the initial parse and an unavailable later selection', async () => {
    vi.mocked(parseSong).mockResolvedValue({ id: 9, name: '程艾影', ar_name: '赵雷', al_name: '', pic: '', level: 'lossless', url: '/lossless.flac', size: '29 MB', lyric: '', tlyric: '', yrc: '' })
    vi.mocked(getSongSource).mockResolvedValueOnce({ level: null, url: null, size_formatted: '0 B' })
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    const load = vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
    const wrapper = mount(App, { props: downloadProps, attachTo: document.body })
    await chooseQuality(wrapper.get('.quality-field'), 'Hi-Res')
    await wrapper.get('.query-input input').setValue('9')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(parseSong).toHaveBeenCalledExactlyOnceWith('9', 'hires')
    expect(wrapper.get('.quality-notice').text()).toContain('所选「Hi-Res音质」未返回，已回退为「无损音质」')
    expect(wrapper.get('audio').attributes('src')).toBe('/lossless.flac')

    await chooseQuality(wrapper.get('.quality-field'), '杜比全景声')
    await flushPromises()

    expect(wrapper.get('.quality-notice').text()).toContain('「杜比全景声」切换失败，保留「无损音质」')
    expect(wrapper.get('audio').attributes('src')).toBe('/lossless.flac')
    wrapper.unmount()
    pause.mockRestore()
    load.mockRestore()
  })

  it('keeps upstream socket details collapsed and clears the alert after a successful retry', async () => {
    const original = "API调用失败: HTTP请求失败: HTTPSConnectionPool(host='interface3.music.163.com'): NewConnectionError [WinError 10013]"
    vi.mocked(searchMusic).mockRejectedValueOnce(new Error(original)).mockResolvedValueOnce([])
    const wrapper = mount(App)
    await wrapper.get('.query-input input').setValue('九万字')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    const alert = wrapper.get('.feedback-alert')
    expect(alert.get('.ant-alert-message').text()).toBe('暂时连不上网易云音乐')
    expect(alert.get('details').attributes('open')).toBeUndefined()
    expect(alert.get('pre').text()).toBe(original)
    await alert.get('button').trigger('click')
    await flushPromises()
    expect(searchMusic).toHaveBeenLastCalledWith('九万字', 30)
    expect(wrapper.find('.feedback-alert').exists()).toBe(false)
    wrapper.unmount()
  })

  it('shows an actionable message when search fails', async () => {
    vi.mocked(searchMusic).mockRejectedValue(new Error('服务暂时不可用'))

    const wrapper = mount(App)
    await wrapper.find('[data-mode="search"]').trigger('click')
    await wrapper.find('input[aria-label="搜索或解析内容"]').setValue('Missing song')
    await wrapper.find('form').trigger('submit')

    expect(wrapper.text()).toContain('服务暂时不可用')
  })

  it('keeps a row task across navigation and resumes it on reload without saving the source URL', async () => {
    const track = { id: 7, name: 'Blue Bird', url: 'https://private.example/song' }
    vi.mocked(searchMusic).mockResolvedValueOnce([track])
    vi.mocked(downloadSongWithFilename).mockImplementationOnce(async (_id, _level, _fields, report, transfer) => {
      transfer!.token = 'pending-test'
      report!({ label: '服务器下载音频', percent: 38 })
      return new Promise(() => {})
    })
    const wrapper = mount(App, { props: downloadProps })
    await wrapper.get('.query-input input').setValue(track.name)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    await wrapper.get('[aria-label="下载音频：Blue Bird"]').trigger('click')
    await wrapper.get('.brand-mark').trigger('click')
    await wrapper.get('[aria-label="偏好设置"]').trigger('click')
    await wrapper.get('.task-trigger').trigger('click')
    expect(document.querySelector('#download-tasks')?.textContent).toContain('38%')
    expect(sessionStorage.getItem('ct_active_downloads:local')).not.toContain('private.example')
    wrapper.unmount()

    vi.mocked(downloadSongWithFilename).mockRejectedValueOnce(new Error('下载任务已过期，请重试'))
    const restored = mount(App, { props: downloadProps })
    await flushPromises()
    expect(vi.mocked(downloadSongWithFilename).mock.calls.at(-1)?.[4]?.token).toBe('pending-test')
    await restored.get('.task-trigger').trigger('click')
    expect(document.querySelector('#download-tasks')?.textContent).toContain('下载任务已过期')
    restored.unmount()
  })

  it('resumes only the unfinished track of a non-ZIP batch', async () => {
    localStorage.setItem('ct_settings', JSON.stringify({ ...DEFAULT_PREFERENCES, batchZip: false }))
    vi.mocked(parseCollection).mockResolvedValueOnce({ title: 'Mix', tracks: [{ id: 7, name: 'One' }, { id: 8, name: 'Two' }] })
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:audio'), revokeObjectURL: vi.fn() }))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    vi.mocked(downloadSongWithFilename)
      .mockResolvedValueOnce({ blob: new Blob(['one']), filename: 'one.mp3' })
      .mockImplementationOnce(async (_id, _level, _fields, report, transfer) => {
        transfer!.token = 'second'
        report!({ label: '服务器下载音频', percent: 60 })
        return new Promise(() => {})
      })
    const wrapper = mount(App, { props: downloadProps })
    await wrapper.get('[data-mode="playlist"]').trigger('click')
    await wrapper.get('.query-input input').setValue('42')
    await wrapper.get('form').trigger('submit')
    await wrapper.get('.batch-download-button').trigger('click')
    await wrapper.get('.selection-bar input').setValue(true)
    await wrapper.get('.download-selected').trigger('click')
    await flushPromises()
    wrapper.unmount()
    vi.mocked(downloadSongWithFilename).mockResolvedValueOnce({ blob: new Blob(['two']), filename: 'two.mp3' })
    const restored = mount(App, { props: downloadProps })
    await flushPromises()
    expect(vi.mocked(downloadSongWithFilename).mock.calls.map(call => call[0])).toEqual([7,8,8])
    expect(vi.mocked(downloadSongWithFilename).mock.calls.at(-1)?.[4]?.token).toBe('second')
    expect(click).toHaveBeenCalledTimes(2)
    expect(sessionStorage.getItem('ct_active_downloads:local')).toBeNull()
    restored.unmount()
    click.mockRestore()
  })

  it('uses server downloads without tags when batch ZIP and batch metadata are disabled', async () => {
    localStorage.setItem('ct_settings', JSON.stringify({ ...DEFAULT_PREFERENCES, batchZip: false, batchMeta: false }))
    vi.mocked(parseCollection).mockResolvedValue({
      title: 'Mix',
      tracks: [{ id: 7, name: 'Blue Bird', artists: 'Ikimono-gakari' }],
    })
    vi.mocked(downloadSongWithFilename).mockResolvedValueOnce({ blob: new Blob(['audio']), filename: 'Blue Bird.mp3' })
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:audio'), revokeObjectURL: vi.fn() }))
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const wrapper = mount(App, { props: downloadProps })
    await wrapper.get('[data-mode="playlist"]').trigger('click')
    await wrapper.find('input[aria-label="搜索或解析内容"]').setValue('42')
    await wrapper.find('form').trigger('submit')
    await wrapper.get('.batch-download-button').trigger('click')
    await wrapper.get('.selection-bar input').setValue(true)
    await wrapper.get('.download-selected').trigger('click')

    await flushPromises()
    expect(parseSong).not.toHaveBeenCalled()
    expect(downloadSongWithFilename).toHaveBeenCalledWith(7, 'standard', ['none'], expect.any(Function), expect.any(Object))
    expect(anchorClick).toHaveBeenCalledOnce()
    anchorClick.mockRestore()
  })

  it('stops individual downloads after the in-flight song and keeps the remainder selected', async () => {
    localStorage.setItem('ct_settings', JSON.stringify({ ...DEFAULT_PREFERENCES, batchZip: false, batchMeta: true }))
    vi.mocked(parseCollection).mockResolvedValue({ title: 'Mix', tracks: [{ id: 7, name: 'One' }, { id: 8, name: 'Two' }] })
    let complete!: (response: {blob: Blob; filename: string}) => void
    vi.mocked(downloadSongWithFilename).mockImplementationOnce(() => new Promise(resolve => { complete = resolve }))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const wrapper = mount(App, { props: downloadProps })
    await wrapper.get('[data-mode="playlist"]').trigger('click')
    await wrapper.get('.query-input input').setValue('42')
    await wrapper.get('form').trigger('submit')
    await wrapper.get('.batch-download-button').trigger('click')
    await wrapper.get('.selection-bar input').setValue(true)
    await wrapper.get('.download-selected').trigger('click')
    await wrapper.get('.selection-bar').findAll('button').find(b => b.text().includes('完成当前首后停止'))!.trigger('click')
    complete({ blob: new Blob(['one']), filename: 'one.mp3' })
    await flushPromises()
    expect(downloadSongWithFilename).toHaveBeenCalledTimes(1)
    expect(wrapper.get('.batch-status').text()).toContain('已停止')
    expect(wrapper.get('.download-selected').text()).toContain('继续下载剩余 1 首')
    await wrapper.get('.task-trigger').trigger('click')
    expect(document.querySelector('#download-tasks')?.textContent).toContain('继续下载剩余 1 首')
    expect(click).toHaveBeenCalledOnce()
    wrapper.unmount()
    click.mockRestore()
  })

  it('opens settings from the toolbar and saves a selected filename format', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const wrapper = mount(App, { props: downloadProps, attachTo: document.body })
    await wrapper.get('[aria-label="偏好设置"]').trigger('click')
    const filename = wrapper.get('[aria-label="文件命名格式"]')
    await filename.get('.ant-select-selector').trigger('mousedown', { button: 0 })
    await filename.get('.ant-select-selector').trigger('click')
    ;(document.body.querySelector('.filename-menu [title="歌手 - 歌曲名"]') as HTMLElement).click()
    await flushPromises()
    expect(JSON.parse(localStorage.getItem('ct_settings') || '{}').filename).toBe('artist-name')
    expect(wrapper.find('.settings-view').exists()).toBe(true)
    wrapper.unmount()
  })

  it('counts both theme clicks before the first snapshot is ready', async () => {
    const original = Object.getOwnPropertyDescriptor(document, 'startViewTransition')
    const skip = vi.fn()
    let snapshot!: () => Promise<void>
    let finish!: () => void
    vi.stubGlobal('CSS', { ...window.CSS, registerProperty: vi.fn() })
    Object.defineProperty(document, 'startViewTransition', { configurable:true, value:(paint: () => Promise<void>) => {
      snapshot = paint
      return { ready:Promise.resolve(), skipTransition:skip, finished:new Promise<void>(resolve => { finish = resolve }) }
    } })
    const wrapper = mount(App)
    try {
      const button = wrapper.get('.theme-glyph').element.closest('button')!
      button.click()
      expect(JSON.parse(localStorage.getItem('ct_settings')!).theme).toBe('dark')
      const staleSnapshot = snapshot
      const finishFirst = finish
      button.click()
      await staleSnapshot()
      finishFirst()
      expect(document.documentElement.classList.contains('theme-live')).toBe(false)
      expect(skip).toHaveBeenCalledTimes(1)
      expect(JSON.parse(localStorage.getItem('ct_settings')!).theme).toBe('light')
      await snapshot()
      expect(document.documentElement.dataset.theme).toBe('light')
    } finally {
      finish?.()
      await flushPromises()
      wrapper.unmount()
      vi.unstubAllGlobals()
      if (original) Object.defineProperty(document, 'startViewTransition', original)
      else Reflect.deleteProperty(document, 'startViewTransition')
    }
  })

  it('applies the selected theme to the document and follows system color changes', async () => {
    localStorage.setItem('ct_settings', JSON.stringify({ ...DEFAULT_PREFERENCES, theme: 'system' }))
    let onColorSchemeChange: ((event: MediaQueryListEvent) => void) | undefined
    const mediaQuery = {
      matches: false,
      media: '(prefers-color-scheme: dark)',
      addEventListener: vi.fn((_type: string, listener: (event: MediaQueryListEvent) => void) => { onColorSchemeChange = listener }),
      removeEventListener: vi.fn(),
    } as unknown as MediaQueryList
    const matchMedia = vi.spyOn(window, 'matchMedia').mockReturnValue(mediaQuery)
    const wrapper = mount(App)

    expect(document.documentElement.dataset.theme).toBe('light')
    onColorSchemeChange?.({ matches: true } as MediaQueryListEvent)
    await wrapper.vm.$nextTick()
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(wrapper.find('.floating-toolbar button[aria-label="切换浅色模式"]').exists()).toBe(true)

    await wrapper.get('.floating-toolbar button[aria-label="切换浅色模式"]').trigger('click')
    await wrapper.vm.$nextTick()
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(wrapper.find('.floating-toolbar button[aria-label="切换深色模式"]').exists()).toBe(true)

    wrapper.unmount()
    matchMedia.mockRestore()
  })

  it('waits for cookie consent before starting the welcome tour', async () => {
    vi.useFakeTimers()
    const wrapper = mount(App)
    const body = new DOMWrapper(document.body)

    await vi.advanceTimersByTimeAsync(700)
    expect(body.find('.tour-card').exists()).toBe(false)

    await body.get('[data-consent="necessary"]').trigger('click')
    await vi.advanceTimersByTimeAsync(700)
    expect(body.find('.tour-card').exists()).toBe(true)

    wrapper.unmount()
  })
})
