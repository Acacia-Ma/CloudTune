import { mount } from '@vue/test-utils'
import { ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { scrubbingKey } from '../utils/playerContext'
import PlayerProgress from './PlayerProgress.vue'
import TrackList from './TrackList.vue'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('slows touch seeking above the track, commits once and cancels cleanly', async () => {
  const scrubbing = ref(false)
  const player = mount(PlayerProgress, {
    props: { duration: 200, seconds: 12, disabled: false, lyric: '[00:02.00]Opening' },
    global: { provide: { [scrubbingKey as symbol]: scrubbing } },
  })
  const range = player.get('input')
  vi.spyOn(range.element, 'getBoundingClientRect').mockReturnValue(new DOMRect(0,0,215,40))
  const start = { touches: [{ clientX: 57.5, clientY: 100 }] }
  await range.trigger('touchstart', start)
  expect(scrubbing.value).toBe(true)
  await range.trigger('touchmove', { touches: [{ clientX: 157.5, clientY: 20 }] })
  expect(player.get('.seek-tip').text()).toContain('精调')
  expect(player.get('.seek-tip').text()).toContain('Opening')
  expect(player.emitted('seek')).toBeUndefined()
  await range.trigger('touchend')
  expect(player.emitted('seek')).toEqual([[65]])
  expect(scrubbing.value).toBe(false)
  await range.trigger('touchstart', start)
  await range.trigger('touchcancel')
  expect(scrubbing.value).toBe(false)
  expect(player.emitted('seek')).toHaveLength(1)
  player.unmount()
})

it('switches mobile collections from playback to full-row selection', async () => {
  vi.stubGlobal('matchMedia',()=>({matches:true,addListener(){},removeListener(){}}))
  const tracks = [{id:1,name:'First'},{id:2,name:'Second'}]
  const list = mount(TrackList,{ props:{tracks,title:'Mix',previewQuality:'standard'} })
  await list.get('.all-songs').trigger('click')
  expect(list.emitted('playAll')).toHaveLength(1)
  expect(list.findAll('.row-more')).toHaveLength(2)
  await list.get('.batch-download-button').trigger('click')
  await list.get('.track-title').trigger('click')
  expect(list.emitted('select')).toBeUndefined()
  expect(list.findAll('[data-chosen=true]')).toHaveLength(1)
  await list.get('.download-selected').trigger('click')
  expect(list.emitted('downloadAll')).toEqual([[[tracks[0]]]])
  list.unmount()
})
