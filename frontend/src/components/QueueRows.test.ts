import { mount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import { expect, it } from 'vitest'
import QueueRows from './QueueRows.vue'
import { queueContext } from '../utils/playerContext'
import { queueKeys } from '../utils/queueKeys'

it('keeps the current track and folded sections out of keyboard selection', async () => {
  const mode = ref('单曲循环')
  const wrapper = mount(QueueRows, {
    props: { tracks: [
      {id:1,name:'之前',heard:true}, {id:2,name:'当前'}, {id:3,name:'之后'},
    ], id:2, playing:true },
    global: { provide: { [queueContext]: { mode, duration:ref(0), elapsed:ref(0) } } },
  })
  expect(wrapper.find('.current .row-meta').text()).toBe('单曲循环')
  expect(wrapper.text()).not.toContain('下一首')
  mode.value = '列表循环'
  await nextTick()
  expect(wrapper.text()).toContain('下一首')
  const selected = ref<string[] | null>(null)
  const root = wrapper.get('.current').element.parentElement!
  root.addEventListener('keydown',queueKeys(selected,()=>{},()=>{}))
  root.dispatchEvent(new KeyboardEvent('keydown',{key:'a',ctrlKey:true}))
  expect(selected.value).toEqual(['3'])
  wrapper.unmount()
})

it('supports navigation inside a filtered queue without selecting hidden tracks', async () => {
  const wrapper = mount(QueueRows, {attachTo:document.body, props:{
    tracks:[{id:1,name:'One',heard:true},{id:2,name:'Two'},{id:3,name:'Three'}],id:2,playing:false,
  }})
  const root = wrapper.get('.current').element.parentElement!
  root.tabIndex = -1
  root.addEventListener('keydown',queueKeys(ref(null),()=>{},()=>{}))
  try {
    root.dispatchEvent(new KeyboardEvent('keydown',{key:'Home'}))
    expect(document.activeElement?.textContent).toContain('Two')
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}))
    expect(document.activeElement?.textContent).toContain('Three')
  } finally { wrapper.unmount() }
})
