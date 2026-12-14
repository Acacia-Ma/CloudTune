import { inject, nextTick, onUnmounted, provide, watch, type InjectionKey } from 'vue'
import { usePhone } from './usePhone'

type Layer = { priority:number; close:()=>void }
type Register = (layer:Layer, visible:boolean)=>void
const key:InjectionKey<Register> = Symbol('mobileBack')

// One entry per visible layer. UI dismissals consume the same entries as Back.
export function setupMobileBack() {
  const layers = new Set<Layer>()
  const session = Date.now()
  const history = window.history
  const restoration = history.scrollRestoration
  let depth = 0
  let moving = false
  let disposed = false
  function reconcile() {
    if (disposed || moving) return
    if (depth > layers.size) {
      moving = true
      history.go(layers.size-depth)
      return
    }
    while (depth < layers.size) {
      history.scrollRestoration = 'manual'
      history.pushState({ ...history.state, session, depth:++depth }, '')
    }
    if (!depth) history.scrollRestoration = restoration
  }
  function pop(e:PopStateEvent) {
    const target = e.state?.session === session ? e.state.depth : 0
    if (!moving && depth > target) {
      const ordered = [...layers].sort((a,b)=>b.priority-a.priority)
      for (const layer of ordered.slice(0,depth-target)) {
        layers.delete(layer)
        layer.close()
      }
    }
    depth = target
    moving = false
    nextTick(reconcile)
  }
  window.addEventListener('popstate',pop)
  onUnmounted(()=>{
    disposed = true
    window.removeEventListener('popstate',pop)
    history.scrollRestoration = restoration
  })
  const register:Register = (layer, visible)=>{
    if (visible) layers.add(layer)
    else layers.delete(layer)
    nextTick(reconcile)
  }
  provide(key, register)
  return register
}

export function useBack(visible:()=>boolean, close:()=>void, priority:number, register=inject(key,null)) {
  if (!register) return
  const phone = usePhone(true)
  const layer = { priority, close }
  watch(()=>phone.value && visible(), value=>register(layer,value), { immediate:true })
  onUnmounted(()=>register(layer,false))
}
