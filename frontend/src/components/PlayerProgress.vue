<script setup lang="ts">
import { getCurrentLyricIndex, getLyricLines } from '../utils/lyrics'
import { timeDisplay } from '../utils/playerPrefs'
import { scrubbingKey, offsetKey } from '../utils/playerContext'
import { computed, inject, ref, onBeforeUnmount } from 'vue'
import { formatTime } from '../utils/formatTime'

const props = defineProps<{ buffered?: [number,number][]; lyric?: string; yrc?: string; seconds: number; duration: number; disabled: boolean }>()
const emit = defineEmits<{ seek: [seconds: number] }>()
const remaining = computed({
  get: () => timeDisplay.value === 'remaining',
  set: value => { timeDisplay.value = value ? 'remaining' : 'total' }
})
const layers = computed(() => {
  const fill = percent(current.value)
  return ['linear-gradient(to right,var(--primary) ' + fill + ',transparent ' + fill + ')',
    ...(props.buffered || []).map(([a,b]) => 'linear-gradient(to right,transparent ' + percent(a) + ',color-mix(in srgb,var(--text-2) 42%,transparent) ' + percent(a) + ' ' + percent(b) + ',transparent ' + percent(b) + ')'),
    'linear-gradient(var(--track),var(--track))'
  ].join(',')
})
const drag = ref<number | null>(null)
const hover = ref<number | null>(null)
const current = computed(() => drag.value ?? props.seconds)
const preview = computed(() => drag.value ?? hover.value)
const delay = inject(offsetKey, ref(0))
const lines = computed(() => getLyricLines(props.lyric || '', '', props.yrc))
const caption = computed(() => {
  if (preview.value === null) return ''
  const index = getCurrentLyricIndex(lines.value, (preview.value - delay.value) * 1000)
  return lines.value[index]?.text.trim()
})
const percent = (value: number) => props.duration ? Math.min(100, value / props.duration * 100) + '%' : '0%'

function point(event: PointerEvent) {
  if (event.pointerType === 'touch' || drag.value !== null) return
  const rect = (event.currentTarget as HTMLInputElement).getBoundingClientRect()
  // Match the native range thumb's travel between its two end positions.
  const ratio = (event.clientX - rect.left - 6) / Math.max(1, rect.width - 12)
  hover.value = props.duration * Math.min(1, Math.max(0, ratio))
}

const scrubbing=inject(scrubbingKey,ref(false))
const precise=ref(false)
let touch:{x:number;y:number;width:number;value:number}|undefined
function beginSeek(event:TouchEvent) {
  if(event.touches.length!==1 || props.disabled || !props.duration) return clearPreview()
  const {clientX:x,clientY:y}=event.touches[0]
  const box=(event.currentTarget as HTMLElement).getBoundingClientRect()
  const width=Math.max(1,box.width-15)
  const value=props.duration*Math.max(0,Math.min(1,(x-box.left-7.5)/width))
  touch={x,y,width,value}
  drag.value=value
  scrubbing.value=true
  if(event.cancelable) event.preventDefault()
}
function moveSeek(event:TouchEvent) {
  if(!touch) return
  if(event.touches.length!==1) return clearPreview()
  if(event.cancelable) event.preventDefault()
  const {clientX:x,clientY:y}=event.touches[0]
  precise.value=touch.y-y>48
  const delta=(x-touch.x)*props.duration/touch.width*(precise.value ? .15 : 1)
  touch.x=x
  touch.value=Math.min(props.duration,Math.max(0,touch.value+delta))
  drag.value=touch.value
}
function finishSeek(event:TouchEvent){
  if(!touch) return
  if(event.cancelable) event.preventDefault()
  const seconds=touch.value
  clearPreview()
  emit('seek',seconds)
}
onBeforeUnmount(clearPreview)
function clearPreview() {
  if(touch) scrubbing.value=false
  touch=undefined
  precise.value=false
  drag.value = hover.value = null
}

function release() {
  if(touch) return
  // Native range change fires after pointerup. Keep the draft until it commits.
  hover.value = null
  if (drag.value !== null) requestAnimationFrame(() => { drag.value = null })
}

function commit(event: Event) {
  if(touch) return
  const value = (event.target as HTMLInputElement).valueAsNumber
  clearPreview()
  emit('seek', value)
}
</script>

<template>
  <div class="player-progress">
    <span class="player-time">{{ formatTime(current) }}</span>
    <div class="seek-track" :class="{scrubbing:drag!==null}">
      <input @touchstart="beginSeek" @touchmove="moveSeek" @touchend="finishSeek" @touchcancel="clearPreview" class="player-seek" type="range" min="0" :max="duration" step="0.1" :value="current"
        :style="{ '--seek-fill': percent(current), backgroundImage:layers }" aria-label="播放进度" :aria-valuetext="formatTime(current)"
        :disabled="disabled || !duration" @pointerenter="point" @pointermove="point" @pointerleave="hover = null"
        @input="drag = ($event.target as HTMLInputElement).valueAsNumber" @change="commit"
        @pointerup="release" @pointercancel="clearPreview" @blur="clearPreview" />
      <span v-if="preview !== null && duration && !disabled" class="seek-tip" :class="{ caption }" aria-hidden="true"
        :style="{ left: caption ? 'clamp(min(45%,120px), ' + percent(preview) + ', 100% - min(45%,120px))' : 'clamp(28px, ' + percent(preview) + ', 100% - 28px)' }">{{precise?'精调 · ':''}}{{ formatTime(preview) }}<b v-if="caption">{{ caption }}</b></span>
    </div>
    <button class="player-time" :title="remaining ? '显示总时长' : '显示剩余时间'" @click="remaining = !remaining">{{ remaining ? '−' + formatTime(Math.max(0,duration-current)) : formatTime(duration) }}</button>
  </div>
</template>

<style scoped>
.player-progress { display: grid; grid-template-columns: 34px minmax(0, 1fr) 44px; align-items: center; gap: 9px; }
.player-time { color: var(--text-3, #98a1b0); font: 11px/1.4 ui-monospace, monospace; font-variant-numeric: tabular-nums; }
.player-time:last-child { text-align: right; }
.player-seek { --slider-rest: var(--border-2, #38404a); --slider-thumb: var(--primary); width: 100%; margin: 0; border-radius: 99px; appearance: none; background: linear-gradient(to right, var(--primary) var(--seek-fill, 0%), var(--slider-rest) var(--seek-fill, 0%)); cursor: pointer; }
.player-seek::-webkit-slider-thumb { width: 12px; height: 12px; border: 2px solid var(--card-solid, #171b21); border-radius: 50%; appearance: none; background: var(--slider-thumb); box-shadow: 0 0 0 1px var(--slider-thumb); }
.player-seek::-moz-range-thumb { width: 12px; height: 12px; box-sizing: border-box; border: 2px solid var(--card-solid, #171b21); border-radius: 50%; background: var(--slider-thumb); box-shadow: 0 0 0 1px var(--slider-thumb); }
.player-seek:disabled { cursor: not-allowed; opacity: .4; }
.seek-track { position: relative; min-width: 0; height: 16px; }
.player-seek { position: absolute; inset: -4px 0; height: 24px; background-size: 100% 4px; background-position: center; background-repeat: no-repeat; }
.seek-tip {
  position: absolute; bottom: calc(100% + 5px); transform: translateX(-50%); pointer-events: none;
  background: var(--surface-raised); color: var(--text-strong); border: 1px solid var(--border);
  box-shadow: 0 4px 12px #0002; border-radius: 8px; font: 12px/1.5 ui-monospace, monospace;
  padding: 3px 8px; z-index: 2;
}
@media (max-width: 800px) {
  .mini-inner .player-progress { display: block; position: absolute; inset: -8px 0 auto; }
  .mini-inner .player-progress .player-time { display: none; }
}
.seek-tip.caption { width:max-content; max-width:min(90%,240px); box-sizing:border-box; text-align:center; color:var(--primary); padding:6px 10px; }
.seek-tip b { display:block; white-space:nowrap; text-overflow:ellipsis; overflow:hidden; color:var(--text-strong); font:500 13px/1.6 sans-serif; }
button.player-time { background:none; border:0; padding:0; cursor:pointer; }
button.player-time:hover { color:var(--primary); }
.player-seek { transition:background-size .16s; }
.player-seek:hover { background-size:100% 6px; }
@media(hover:hover) {
  .player-seek { transition:background-size .18s; }
  .player-seek:hover { background-size:100% 6px; }
}
@media(max-width:800px) {
  .player-seek { height:40px; inset:-12px 0; touch-action:pan-y; }
  .player-seek:active { background-size:100% 6px; }
  .seek-tip { bottom:calc(100% + 28px); font-size:14px; white-space:nowrap; }
  .mini-inner .player-seek { height:32px; inset:-8px 0; }
  .player-seek::-webkit-slider-thumb { height:15px; width:15px; }
}
@media(pointer:coarse),(max-width:800px){
  .player-seek { touch-action:none }
  .scrubbing .player-seek { background-size:100% 7px }
  .mini-inner .player-progress { inset:-8px 18px auto }
  .mini-inner .player-seek { background-size:100% 3px }
  .mini-inner .scrubbing .player-seek { background-size:100% 5px }
  .mini-inner .seek-track:not(.scrubbing) .player-seek::-webkit-slider-thumb { opacity:0 }
  .mini-inner .seek-track:not(.scrubbing) .player-seek::-moz-range-thumb { opacity:0 }
}
</style>
