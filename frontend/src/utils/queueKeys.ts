import type { Ref } from 'vue'
import type { QueueEdit } from './playQueue'

export function queueKeys(selection:Ref<string[] | null>, edit:(e:QueueEdit)=>void, undo:()=>void) {
  return (event:KeyboardEvent) => {
    const el = event.target as HTMLElement
    const root = event.currentTarget as HTMLElement
    const key = event.key.toLowerCase()
    const mod = event.ctrlKey || event.metaKey
    if (event.altKey || event.isComposing || event.defaultPrevented) return
    const input = root.querySelector<HTMLInputElement>('input[type=search]')
    const rows = Array.from(root.querySelectorAll<HTMLButtonElement>('.queue-item:not([hidden]) .queue-track:enabled'))
    if (mod && key === 'f' && !selection.value) {
      event.preventDefault()
      if (input) { input.focus(); input.select() }
      else root.querySelector<HTMLButtonElement>('[aria-label="搜索队列"]')?.click()
      return
    }
    if (key === 'escape' && input && el !== input) {
      root.querySelector<HTMLButtonElement>('[aria-label="搜索队列"]')?.click()
      root.focus({preventScroll:true})
      event.preventDefault()
      event.stopPropagation()
      return
    }
    if (!mod && !event.shiftKey && (el === input || el === root || el.closest('.queue-item,.section,[aria-label="搜索队列"],[aria-label="定位当前歌曲"]'))) {
      const i = rows.indexOf(el as HTMLButtonElement)
      let target = -1
      if (key === 'arrowdown') target = Math.min(rows.length-1,i+1)
      if (key === 'arrowup') target = i < 0 ? rows.length-1 : Math.max(0,i-1)
      if (key === 'home' && el !== input) target = 0
      if (key === 'end' && el !== input) target = rows.length-1
      if (key === 'enter' && el === input) {
        event.preventDefault()
        rows[0]?.click()
        return
      }
      if (target >= 0 && rows[target]) {
        event.preventDefault()
        event.stopPropagation()
        rows[target].focus({preventScroll:true})
        rows[target].scrollIntoView?.({block:'nearest'})
        return
      }
    }
    if (el.closest('input:not([type=checkbox]),textarea,select,[contenteditable=true]')) return
    if (mod && key === 'a') {
      const ids = Array.from(root.querySelectorAll<HTMLElement>('.queue-item:not(.current):not([hidden])'))
        .map(row => row.dataset.id!).filter(Boolean)
      if (!ids.length) return
      selection.value = ids
    } else if (mod && key === 'z' && !event.shiftKey) undo()
    else if (selection.value && key === 'escape') selection.value = null
    else if (selection.value?.length && key === 'delete') {
      edit({action:'batchRemove', ids:selection.value})
      selection.value = null
    } else return
    root.focus({preventScroll:true})
    event.preventDefault()
    event.stopPropagation()
  }
}
