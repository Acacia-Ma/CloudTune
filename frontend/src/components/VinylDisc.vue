<script setup lang="ts">
import { motionEnabled } from '../utils/motion'
defineProps<{ artwork?: string | null; playing: boolean; hoverable?: boolean }>()
const ramps = new WeakMap<HTMLElement, number>()
function stopRamp(el: HTMLElement) {
  const frame = ramps.get(el)
  if (frame !== undefined) cancelAnimationFrame(frame)
  ramps.delete(el)
}
const vSpin = {
  mounted(el: HTMLElement, binding: { value: boolean }) {
    if (binding.value) rampSpin(el, true)
  },
  updated(el: HTMLElement, binding: { value: boolean; oldValue: boolean | null }) {
    if (binding.value !== binding.oldValue) rampSpin(el, binding.value)
  },
  beforeUnmount: stopRamp,
}

function rampSpin(el: HTMLElement, playing: boolean) {
  const interrupted = ramps.has(el)
  stopRamp(el)
  if (!motionEnabled() || !el.getAnimations || typeof CSSAnimation === 'undefined') return
  const spin = el.getAnimations().find(a => a instanceof CSSAnimation && a.animationName.includes('record-spin'))
  if (!spin) return
  const start = performance.now()
  const from = playing && !interrupted ? 0 : spin.playbackRate
  const duration = playing ? 490 : 760
  spin.play()
  const step = (now: number) => {
    if (!motionEnabled() || spin.playState === 'idle') return stopRamp(el)
    const t = Math.min(1, Math.max(0, (now - start) / duration))
    // Keep the current angular velocity when the user reverses mid-ramp.
    spin.playbackRate = playing ? from + (1 - from) * t * (2 - t) : from * (1 - t) ** 1.5
    if (t < 1) ramps.set(el, requestAnimationFrame(step))
    else {
      ramps.delete(el)
      if (!playing) spin.pause()
    }
  }
  step(start)
}
</script>

<template>
  <span class="record vinyl-disc" :class="{ 'is-spinning': playing }" aria-hidden="true">
    <span class="rotor" v-spin="hoverable ? false : playing">
      <Transition name="label-fade">
        <img v-if="artwork" :key="artwork" :src="artwork" alt="" referrerpolicy="no-referrer" />
        <span v-else class="record-fallback">♫</span>
      </Transition>
    </span>
  </span>
</template>

<style scoped>
.record { position:relative; display:block; aspect-ratio:1; }
/* The grooves rotate under a stationary light. */
.record:not(.record-vinyl)::after {
  content:''; position:absolute; inset:1%; border-radius:50%; pointer-events:none;
  background:conic-gradient(from -20deg,transparent 0 13%,#fff2 19%,transparent 24% 62%,#fff1 69%,transparent 76%);
  mask-image:radial-gradient(circle,transparent 0 30%,#000 37% 67%,transparent 71%);
  opacity:.55; transition:opacity .48s;
}
.record.is-spinning::after { opacity:.85 }
.rotor {
  position:absolute; inset:0; display:grid; grid-template:100% / 100%; place-items:center; border-radius:inherit;
  background:conic-gradient(from 35deg,transparent,#fff1 10%,transparent 24%,transparent 80%,#0001);
  animation:record-spin var(--spin-time,8s) linear infinite paused;
}
.is-spinning .rotor { animation-play-state:running; }
.rotor :is(img,.record-fallback) {
  grid-area:1/1; width:var(--label-size,36%); aspect-ratio:1; object-fit:cover;
  border-radius:50%; box-shadow:0 0 0 1px #ffffff30;
}
.record-fallback { display:grid; place-items:center; background:var(--primary); color:var(--ink-on-fill); }
.rotor::after {
  content:""; position:absolute; width:4%; aspect-ratio:1; border-radius:50%;
  background:radial-gradient(circle,#101114 30%,#ddd 35%,#80888c 58%,#090a0c 65%);
}
.label-fade-enter-active,.label-fade-leave-active { transition:opacity .38s ease; }
.label-fade-enter-from,.label-fade-leave-to { opacity:0; }
@keyframes record-spin { to { transform:rotate(1turn); } }
@media (prefers-reduced-motion:reduce) {
  .rotor { animation-duration:var(--spin-time,8s) !important; animation-iteration-count:infinite !important; }
}
</style>
