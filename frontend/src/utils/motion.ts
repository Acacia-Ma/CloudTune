import { nextTick } from 'vue'

export type Motion = 'system' | 'full' | 'simple' | 'off'

export function motionEnabled() {
  return document.documentElement.dataset.motion === 'full'
}

export function applyMotion(choice: Motion | undefined, reduced: boolean) {
  document.documentElement.dataset.motion = choice === 'full' || choice === 'simple' || choice === 'off'
    ? choice : reduced ? 'off' : 'full'
}

let active: ViewTransition | undefined
let generation = 0

function clean() {
  const root = document.documentElement
  root.classList.remove('theme-wave', 'theme-live')
  for (const name of ['origin', 'radius', 'softness']) root.style.removeProperty('--wave-' + name)
  active = undefined
}

// Commit the choice immediately. Only painting the palette waits for the snapshot.
export function revealTheme(event: MouseEvent | undefined, paint: () => void) {
  // Restore the live page as the next snapshot source before starting a new wave.
  const request = ++generation
  if (active) {
    active.skipTransition()
    clean()
  }
  if (!event || !motionEnabled() || !document.startViewTransition || !window.CSS?.registerProperty || document.hidden) {
    paint()
    return
  }
  const rect = (event.currentTarget as Element | null)?.getBoundingClientRect?.()
  const x = event.detail ? event.clientX : rect ? rect.left + rect.width / 2 : innerWidth / 2
  const y = event.detail ? event.clientY : rect ? rect.top + rect.height / 2 : innerHeight / 2
  const softness = Math.min(80, Math.max(32, innerWidth * .05))
  const radius = Math.ceil(Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) + softness)
  const root = document.documentElement
  root.style.setProperty('--wave-origin', x + 'px ' + y + 'px')
  root.style.setProperty('--wave-radius', radius + 'px')
  root.style.setProperty('--wave-softness', softness + 'px')
  root.classList.add('theme-wave')
  try {
    const transition = document.startViewTransition(async () => {
      // A skipped transition can still invoke its update callback.
      if (request !== generation) return
      root.classList.add('theme-live')
      paint()
      await nextTick()
    })
    active = transition
    transition.ready.catch(() => {}) // a new click can skip the previous snapshot
    const finish = () => { if (active === transition) clean() }
    transition.finished.then(finish, finish)
  } catch {
    clean()
    paint()
  }
}
