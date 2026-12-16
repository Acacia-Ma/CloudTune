<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import type { PlayerVolume } from '../utils/playerVolume'

const props = defineProps<{ sound: PlayerVolume; disabled?: boolean }>()
const percent = computed(() => Math.round(props.sound.audible * 100))
const label = computed(() => props.sound.audible === 0 ? '取消静音' : '静音')
const description = computed(() => props.sound.muted ? '静音' : percent.value + '%')
let beforeDrag = 0

const visible = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
let wheelDelta = 0
let lastWheel = 0

function feedback() {
  visible.value = true
  clearTimeout(timer)
  timer = setTimeout(() => { visible.value = false }, 950)
}
onBeforeUnmount(() => clearTimeout(timer))

function adjust(event: WheelEvent) {
  if (props.disabled || event.ctrlKey || event.metaKey || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return
  event.preventDefault()
  if (event.timeStamp - lastWheel > 180 || wheelDelta * event.deltaY < 0) wheelDelta = 0
  lastWheel = event.timeStamp
  // Combine small trackpad deltas and cap a single wheel event at one step.
  wheelDelta += event.deltaMode === 0 ? event.deltaY : Math.sign(event.deltaY) * 40
  if (Math.abs(wheelDelta) < 40) return
  const next = Math.max(0, Math.min(100, percent.value - Math.sign(wheelDelta) * 5))
  wheelDelta = 0
  if (next !== percent.value) props.sound.set(next / 100, 0)
  feedback()
}

function change(event: Event) {
  feedback()
  props.sound.set((event.target as HTMLInputElement).valueAsNumber, beforeDrag)
}
</script>

<template>
  <div class="volume-control" :class="{ 'is-muted': sound.audible === 0 }" @wheel="adjust">
    <span v-if="visible" class="volume-tip" aria-hidden="true">{{ percent }}%</span>
    <button type="button" class="volume-toggle" :aria-label="label" :title="label"
      :disabled="disabled" @click="sound.toggle(); feedback()">
      <svg :key="sound.audible === 0 ? 'muted' : 'audible'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
        stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M3 9h4l5-4v14l-5-4H3z" />
        <path v-if="sound.audible === 0" d="m16 10 5 5m0-5-5 5" />
        <template v-else>
          <path d="M15.5 9a4.5 4.5 0 0 1 0 6" />
          <path v-if="percent > 50" d="M18.5 6a8.5 8.5 0 0 1 0 12" />
        </template>
      </svg>
    </button>
    <input class="volume-slider" type="range" min="0" max="1" step="0.01" :value="sound.audible"
      :style="{ '--seek-fill': percent + '%' }" aria-label="音量" :aria-valuetext="description"
      :disabled="disabled" @pointerdown="beforeDrag = sound.volume"
      @pointerup="beforeDrag = 0" @pointercancel="beforeDrag = 0" @blur="beforeDrag = 0" @input="change" />
    <small class="volume-value" aria-hidden="true">{{ percent }}%</small>
  </div>
</template>

<style scoped>
.volume-control { position: relative; }
.volume-tip {
  position: absolute; bottom: calc(100% + 6px); left: 60%; transform: translateX(-50%);
  padding: 3px 8px; font: 12px/1.5 ui-monospace, monospace; border-radius: 8px; z-index: 2;
  color: var(--text-strong); background: var(--surface-raised); border: 1px solid var(--border);
  box-shadow: 0 4px 12px #0002; pointer-events: none;
}
.mini-volume { gap: 7px; }
.volume-toggle {
  display: grid; flex: none; place-items: center; width: 30px; height: 30px; padding: 0;
  border: 0; border-radius: 50%; color: var(--text-2); background: transparent; cursor: pointer;
}
.volume-toggle svg { width: 18px; height: 18px; }
.volume-toggle:hover:enabled { color: var(--primary); background: var(--primary-a10); }
.volume-toggle:focus-visible { outline: 2px solid var(--primary); outline-offset: 0; }
.volume-slider {
  --thumb: var(--primary);
  flex: 1; min-width: 0; width: 100%; height: 30px; margin: 0; appearance: none; cursor: pointer;
  background: linear-gradient(to right, var(--primary) var(--seek-fill), var(--track, var(--border-2)) var(--seek-fill)) center / 100% 4px no-repeat;
}
.is-muted .volume-slider { --thumb: var(--text-3); }
.volume-slider::-webkit-slider-thumb {
  appearance: none; width: 12px; height: 12px; border-radius: 50%; border: 2px solid var(--surface-raised);
  background: var(--thumb); box-shadow: 0 0 0 1px var(--thumb);
}
.volume-slider::-moz-range-thumb {
  box-sizing: border-box; width: 12px; height: 12px; border-radius: 50%; border: 2px solid var(--surface-raised);
  background: var(--thumb); box-shadow: 0 0 0 1px var(--thumb);
}
:disabled { opacity: .45; cursor: not-allowed; }
.player-volume .volume-toggle svg { width: 21px; height: 21px; }
.player-volume .volume-slider { background-size: 100% 5px; }
.player-volume .volume-slider::-webkit-slider-thumb { width: 15px; height: 15px; }
.player-volume .volume-slider::-moz-range-thumb { width: 15px; height: 15px; }
.volume-value { display:none; }
@media(min-width:801px) {
  .player-volume .volume-value { display:block; text-align:right; font-size:11px; font-variant-numeric:tabular-nums; color:var(--text-2); min-width:32px; }
  .player-volume .volume-tip { display:none; }
}
</style>
