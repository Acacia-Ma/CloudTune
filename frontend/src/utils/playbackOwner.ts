// The most recent play intent owns the shared resume point. A paused tab
// retains its own draft, so a late pagehide cannot overwrite the playing tab.
export function playbackOwner(scope:string, yieldPlayer:()=>void) {
  const key = 'ct:workbench:owner:' + scope
  const tab = crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)
  let channel:BroadcastChannel | undefined
  let latest = ''
  let mine = ''
  let remote = false
  function read() {
    try { return localStorage.getItem(key) || '' } catch { return '' }
  }
  function accept(stamp:string) {
    if (!stamp || stamp === latest) return
    // For concurrent claims the storage value wins, even in the same millisecond.
    const stored = read()
    if (stored ? stored !== stamp : stamp < latest) return
    latest = stamp
    if (stamp === mine) return
    remote = true
    yieldPlayer()
  }
  function check() { accept(read()) }
  function storage(event:StorageEvent) { if (event.key === key) accept(event.newValue || '') }
  function mount() {
    check()
    window.addEventListener('storage',storage)
    window.addEventListener('pageshow',check)
    document.addEventListener('visibilitychange',check)
    try {
      channel = new window.BroadcastChannel(key)
      channel.onmessage = ({data}) => { if (typeof data === 'string') accept(data) }
    } catch { /* Storage events also synchronize ordinary tabs. */ }
  }
  function claim() {
    const clock = Math.max(Date.now(), (parseInt(latest,10)||0)+1, (parseInt(read(),10)||0)+1)
    latest = mine = clock + ':' + tab
    remote = false
    try { localStorage.setItem(key,mine) } catch { /* Broadcast only */ }
    channel?.postMessage(mine)
  }
  function release() {
    if (mine && read() === mine) {
      try { localStorage.removeItem(key) } catch { /* No storage */ }
    }
  }
  function dispose() {
    release()
    channel?.close()
    window.removeEventListener('storage',storage)
    window.removeEventListener('pageshow',check)
    document.removeEventListener('visibilitychange',check)
  }
  function privateTab() {
    const stored = read()
    return remote || (!!stored && stored !== mine)
  }
  return {mount,claim,dispose,release,privateTab,keepPrivate:() => { remote = true }}
}
