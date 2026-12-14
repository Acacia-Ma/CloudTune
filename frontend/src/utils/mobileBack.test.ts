import { mount } from '@vue/test-utils'
import { defineComponent, nextTick, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { setupMobileBack, useBack } from './mobileBack'

afterEach(()=>{
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function screen(phone:boolean) {
  vi.stubGlobal('matchMedia',()=>({matches:phone}))
  const push=vi.spyOn(history,'pushState').mockImplementation(()=>{})
  const go=vi.spyOn(history,'go').mockImplementation(()=>{})
  const queue=ref(false)
  const stage=ref(false)
  const app=mount(defineComponent({
    setup(){
      const register=setupMobileBack()
      useBack(()=>queue.value,()=>{ queue.value=false },60,register)
      useBack(()=>stage.value,()=>{ stage.value=false },50,register)
      return ()=>null
    }
  }))
  return {app,queue,stage,push,go}
}

it('closes the queue before the player and consumes UI dismissals only once',async()=>{
  const {app,queue,stage,push,go}=screen(true)
  try {
    stage.value=queue.value=true
    await nextTick()
    await nextTick()
    expect(push).toHaveBeenCalledTimes(2)
    window.dispatchEvent(new PopStateEvent('popstate',{state:push.mock.calls[0][0]}))
    await nextTick()
    expect(queue.value).toBe(false)
    expect(stage.value).toBe(true)
    expect(go).not.toHaveBeenCalled()
    stage.value=false
    await nextTick()
    await nextTick()
    expect(go).toHaveBeenCalledWith(-1)
    window.dispatchEvent(new PopStateEvent('popstate',{state:null}))
    await nextTick()
    expect(go).toHaveBeenCalledTimes(1)
  } finally { app.unmount() }
})

it('leaves desktop history untouched',async()=>{
  const {app,queue,push,go}=screen(false)
  try {
    queue.value=true
    await nextTick()
    await nextTick()
    expect(push).not.toHaveBeenCalled()
    expect(go).not.toHaveBeenCalled()
  } finally { app.unmount() }
})
