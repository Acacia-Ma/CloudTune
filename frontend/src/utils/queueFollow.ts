import { watch, type Ref } from 'vue'

// Only explicit browsing suspends following. Programmatic scrolling must not.
export function useQueueFollow(pane:Ref<HTMLElement | null | undefined>, current:()=>unknown,
  visible:()=>boolean, query:Ref<string>, selection:Ref<string[] | null>, locate:Ref<number>, keepBrowse = false) {
  let browsing = false
  let anchor: { id:string; top:number } | undefined
  function remember() {
    const root = pane.value
    if (!root) return
    const top = root.getBoundingClientRect().top
    const row = Array.from(root.querySelectorAll<HTMLElement>('.queue-item')).find(el => el.getBoundingClientRect().bottom > top)
    if (row?.dataset.id) anchor = { id:row.dataset.id, top:row.getBoundingClientRect().top }
  }
  watch(pane, (root,_,cleanup) => {
    if (!root) return
    function browse() { browsing = true }
    function press(e:PointerEvent) { if (e.target === root) browse() }
    function key(e:KeyboardEvent) { if (['PageUp','PageDown','Home','End'].includes(e.key)) browse() }
    root.addEventListener('pointerdown',press)
    root.addEventListener('keydown',key)
    for (const event of ['wheel','touchmove','dragstart']) root.addEventListener(event,browse,{passive:true})
    cleanup(() => {
      root.removeEventListener('pointerdown',press)
      root.removeEventListener('keydown',key)
      for (const event of ['wheel','touchmove','dragstart']) root.removeEventListener(event,browse)
    })
  })
  watch(current, () => { if (browsing || selection.value || query.value) remember() },{flush:'pre'})
  watch([pane,visible,current,locate,query], ([root,shown,,jump,term], old) => {
    if (!root || !shown) return
    if (root !== old[0] || (!keepBrowse && !old[1]) || jump !== old[3] || (!term && old[4])) browsing = false
    if (term && term !== old[4]) { root.scrollTop = 0; return }
    if (selection.value || term || browsing) {
      const saved = anchor
      anchor = undefined
      const row = saved && Array.from(root.querySelectorAll<HTMLElement>('.queue-item')).find(el => el.dataset.id === saved.id)
      if (saved && row?.offsetHeight) root.scrollTop += row.getBoundingClientRect().top - saved.top
      return
    }
    const row = root.querySelector<HTMLElement>('[aria-current=true]')
    if (row) root.scrollTop += row.getBoundingClientRect().top - root.getBoundingClientRect().top - (root.clientHeight-row.offsetHeight)/2
  },{flush:'post'})
}
