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
  updated(el: HTMLElement, binding: { value: boolean; oldValue: boolean | null }) {
    if (binding.value === binding.oldValue || !el.getAnimations || typeof CSSAnimation === 'undefined') return
    const animation = el.getAnimations().find(a => a instanceof CSSAnimation && a.animationName.includes('record-spin'))
    if (!animation || !motionEnabled()) return
    stopRamp(el)
    const start = performance.now()
    const from = binding.value && animation.playbackRate === 1 ? 0 : animation.playbackRate
    const to = Number(binding.value)
    animation.play()
    function step(now: number) {
      const t = Math.min(1, Math.max(0, (now - start) / 580))
      animation!.playbackRate = from + (to - from) * (1 - (1 - t) ** 2)
      if (t < 1) ramps.set(el, requestAnimationFrame(step))
      else if (!to) animation!.pause()
    }
    step(start)
  },
  beforeUnmount: stopRamp,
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
