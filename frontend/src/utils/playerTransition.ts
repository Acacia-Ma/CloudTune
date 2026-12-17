import { nextTick, watch, type Ref } from 'vue'
import { motionEnabled } from './motion'

function snapshot(mini: boolean, destination = false) {
  const root = document.querySelector(mini ? '.mini-player:not(.mini-dock-leave-active)' : '.song-result.current-detail')
  const image = root?.querySelector<HTMLImageElement>(mini ? '.mini-cover img' : '.detail-sleeve:not([inert])')
  const cover = root?.querySelector<HTMLElement>(mini ? '.mini-cover' : '.detail-sleeve:not([inert])')
  const title = root?.querySelector<HTMLElement>(mini ? '.mini-title' : '.player-identity h2')
  const rect = cover?.getBoundingClientRect()
  if (!image?.naturalWidth || !rect?.width || rect.bottom < 0 || rect.top > innerHeight) return
  const label = title?.getBoundingClientRect()
  if (destination && root) {
    // The detail card itself is still rising during its entrance.
    const shift = parseFloat(getComputedStyle(root).translate.split(' ')[1]) || 0
    rect.y -= shift
    if (label) label.y -= shift
  }
  return { image, rect, cover, title, label }
}

// Measure before Vue hides the old player, then after the destination has
// scrolled into view. Only the artwork travels outside the clipped cards.
export function usePlayerTransition(minimized: Ref<boolean>, session: () => number | undefined) {
  watch([minimized, session], ([mini, key], [wasMini, oldKey], cleanup) => {
    if (mini === wasMini || !key || key !== oldKey || !motionEnabled() || !Element.prototype.animate) return
    if (!mini && document.querySelector('.song-loading')) return
    const from = snapshot(wasMini)
    if (!from) return
    const animations: Animation[] = []
    let overlay: HTMLCanvasElement | undefined
    let caption: HTMLElement | undefined
    let cancelled = false
    cleanup(() => {
      cancelled = true
      animations.forEach(animation => animation.cancel())
      overlay?.remove()
      caption?.remove()
    })
    nextTick(() => {
      if (cancelled) return
      const to = snapshot(mini, true)
      if (!to || to.image.src !== from.image.src) return
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      overlay = canvas
      const a = from.rect, b = to.rect
      const size = Math.max(a.width, b.width)
      canvas.width = canvas.height = Math.ceil(size * Math.min(devicePixelRatio, 2))
      ctx.drawImage(from.image, 0, 0, canvas.width, canvas.height)
      canvas.setAttribute('aria-hidden', 'true')
      Object.assign(canvas.style, {
        position:'fixed', top:'0', left:'0', width:size+'px', height:size+'px',
        pointerEvents:'none', zIndex:'1000', transformOrigin:'top left',
      })
      document.body.append(canvas)
      const duration = innerWidth <= 800 ? 310 : 385
      const timing = { duration, easing:'cubic-bezier(.24,.72,.2,1)' }
      const pose = (rect: DOMRect, round: boolean) => ({
        transform:'translate(' + rect.left + 'px,' + rect.top + 'px) scale(' + rect.width / size + ')',
        borderRadius:round ? '50%' : '5%',
      })
      const flight = canvas.animate([pose(a, wasMini), pose(b, mini)], timing)
      animations.push(flight)
      flight.onfinish = () => canvas.remove()
      if (to.cover) animations.push(to.cover.animate([{ opacity:0 }, { opacity:0, offset:.72 }, { opacity:1 }], { duration }))
      if (to.title && to.label?.width && from.label?.width) {
        const x = from.label.left - to.label.left, y = from.label.top - to.label.top
        const style = getComputedStyle(to.title)
        const text = document.createElement('span')
        caption = text
        text.textContent = to.title.textContent
        text.setAttribute('aria-hidden','true')
        Object.assign(text.style, {
          position:'fixed', top:to.label.top+'px', left:to.label.left+'px', pointerEvents:'none',
          zIndex:'1000', transformOrigin:'top left', font:style.font, color:style.color,
          whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis', maxWidth:to.label.width+'px',
        })
        document.body.append(text)
        const scale = from.label.height / to.label.height
        const move = text.animate([
          { transform:'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')', opacity:.7 },
          { transform:'none', opacity:0 },
        ], timing)
        move.onfinish = () => text.remove()
        animations.push(move, to.title.animate([{opacity:0},{opacity:0,offset:.55},{opacity:1}],{duration}))
      }
    })
  })
}
