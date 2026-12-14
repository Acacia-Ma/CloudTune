import { ref, onBeforeUnmount, onMounted, watch, type Ref } from 'vue'

export function useFloatingPlayer(folded: Ref<boolean>) {
  const bar = ref<HTMLElement>()
  const position = ref<{ left: string; top: string }>()
  const menu = ref(false)
  const key = 'ct_float_position'
  let drag: { x:number; y:number; id:number } | undefined
  function place(x:number, y:number, snap = false) {
    if (!bar.value || !folded.value || innerWidth < 1100) return
    const w = innerWidth - bar.value.offsetWidth
    const h = innerHeight - bar.value.offsetHeight
    const fit = (n:number, edge:number) => Math.max(8, Math.min(edge - 8,
      snap && n < 36 ? 12 : snap && n > edge - 36 ? edge - 12 : n))
    position.value = { left:fit(x,w)+'px', top:fit(y,h)+'px' }
  }
  function restore() {
    if (!folded.value || innerWidth < 1100) { position.value = undefined; return }
    try {
      const saved = JSON.parse(localStorage.getItem(key) || 'null')
      if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) place(saved.x,saved.y)
    } catch { /* optional local preference */ }
  }
  function reset() {
    position.value = undefined
    menu.value = false
    try { localStorage.removeItem(key) } catch { /* unavailable */ }
  }
  function start(e:PointerEvent) {
    if (!folded.value || e.button !== 0 || !bar.value || (e.target as Element).closest('button,.float-menu')) return
    const box = bar.value.getBoundingClientRect()
    drag = { x:e.clientX-box.left, y:e.clientY-box.top, id:e.pointerId }
    bar.value.setPointerCapture(e.pointerId)
  }
  function move(e:PointerEvent) {
    if (drag?.id === e.pointerId) place(e.clientX-drag.x,e.clientY-drag.y)
  }
  function end(e:PointerEvent) {
    if (drag?.id !== e.pointerId) return
    drag = undefined
    if (!position.value) return
    place(parseFloat(position.value.left),parseFloat(position.value.top),true)
    try { localStorage.setItem(key,JSON.stringify({ x:parseFloat(position.value.left), y:parseFloat(position.value.top) })) } catch { /* unavailable */ }
  }
  function outside(e:Event) {
    if (!bar.value?.contains(e.target as Node)) menu.value = false
  }
  watch(bar, restore, {flush:'post'})
  watch(folded, () => { menu.value = false; restore() }, {flush:'post'})
  onMounted(() => {
    window.addEventListener('resize',restore)
    document.addEventListener('pointerdown',outside)
  })
  onBeforeUnmount(() => {
    window.removeEventListener('resize',restore)
    document.removeEventListener('pointerdown',outside)
  })
  return {bar, position, menu, start, move, end, reset}
}
