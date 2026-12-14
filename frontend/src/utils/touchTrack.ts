import { onBeforeUnmount } from 'vue'

// Let the browser handle vertical scrolling until a deliberate hold or swipe.
export function touchTrack(actions: {
  swipe: (direction:1|-1, row:HTMLElement) => void
  hold: (row:HTMLElement,y:number) => void
  progress?: (dx:number,row:HTMLElement)=>void
  finish?: ()=>void
  move?: (x:number,y:number) => void
  drop?: () => void
  cancel?: () => void
}) {
  let timer:number | undefined
  let origin:Touch | undefined
  let row:HTMLElement | undefined
  let held = false
  let horizontal = false
  let blockUntil = 0
  function cancel() {
    clearTimeout(timer)
    if (horizontal) actions.finish?.()
    if (held) actions.cancel?.()
    held = horizontal = false
    origin = row = undefined
  }
  onBeforeUnmount(cancel)
  return {
    touchstart(e:TouchEvent) {
      cancel()
      if (e.touches.length !== 1) return
      const el = e.currentTarget as HTMLElement
      if ((e.target as Element).closest('input,.queue-options,.quick,.swipe-remove')) return
      row = el
      origin = e.touches[0]
      timer = window.setTimeout(() => {
        try { if(localStorage.getItem('ct_player_haptic')==='on') navigator.vibrate?.(10) } catch { /* Optional device feedback */ }
        held = true
        actions.hold(el,origin!.clientY)
        blockUntil = Date.now()+700
      },450)
    },
    touchmove(e:TouchEvent) {
      if (!origin || !row) return
      if (e.touches.length !== 1) return cancel()
      const t = e.touches[0]
      if (held) {
        if (e.cancelable) e.preventDefault()
        actions.move?.(t.clientX,t.clientY)
        return
      }
      const dx = Math.abs(t.clientX-origin.clientX)
      const dy = Math.abs(t.clientY-origin.clientY)
      if (Math.max(dx,dy)<8) return
      clearTimeout(timer)
      if (!horizontal && dy*1.3 >= dx) return cancel()
      horizontal = true
      actions.progress?.(t.clientX-origin.clientX,row)
      if (e.cancelable) e.preventDefault()
    },
    touchend(e:TouchEvent) {
      if (!origin || !row) return
      const dx = e.changedTouches[0].clientX-origin.clientX
      if (held || horizontal) {
        if (e.cancelable) e.preventDefault()
        blockUntil = Date.now()+400
        if (held) actions.drop?.()
        else if (Math.abs(dx)>48) actions.swipe(dx<0?1:-1,row)
      }
      cancel()
    },
    touchcancel:cancel,
    clickCapture(e:MouseEvent) {
      if (e.detail && Date.now()<blockUntil && !(e.target as Element).closest('.swipe-remove')) {
        e.preventDefault()
        e.stopPropagation()
      }
    },
  }
}
