<script setup lang="ts">
import { usePhone } from '../utils/usePhone'
import { useBack } from '../utils/mobileBack'

import { queueContext } from '../utils/playerContext'
import type { QueueEdit } from '../utils/playQueue'
import QueueToolbar from './QueueToolbar.vue'
import QueueBatch from './QueueBatch.vue'
import { useQueueFollow } from '../utils/queueFollow'
import { queueKeys } from '../utils/queueKeys'
import QueueRows from './QueueRows.vue'
import { nextTick, computed, inject, ref, useId, watch } from 'vue'
import { CloseOutlined, OrderedListOutlined } from '@ant-design/icons-vue'
import type { SongDetails, Track } from '../types/music'

const context = inject(queueContext,null)
const props = defineProps<{ drawer?: boolean; source?: string; queue: Track[]; order: number[]; song: SongDetails; playing: boolean }>()
const emit = defineEmits<{ visible: [boolean]; select: [Track]; toggle: []; edit: [edit: QueueEdit] }>()
const panelId = useId()
const root = ref<HTMLElement>()
const trigger = ref<HTMLButtonElement>()
const list = ref<HTMLElement>()
const panel = ref<HTMLElement>()
const open = ref(false)
const phone = usePhone(true)
const tall = ref(false)
const offset = ref(0)

useBack(()=>open.value,close,60)
const dragging = ref(false)
let startY=0, height=0, lastY=0, lastTime=0, speed=0
function grab(e:PointerEvent) {
  startY=lastY=e.clientY
  lastTime=e.timeStamp
  speed=0
  height=panel.value?.getBoundingClientRect().height || 0
  dragging.value=true
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}
function pull(e:PointerEvent) {
  if(!dragging.value) return
  speed=(e.clientY-lastY)/Math.max(1,e.timeStamp-lastTime)
  lastTime=e.timeStamp
  lastY=e.clientY
  offset.value=e.clientY-startY
}
function release(e:PointerEvent) {
  const distance=offset.value
  const projected=distance+(e.timeStamp-lastTime<100 ? speed*115 : 0)
  dragging.value=false
  if(Math.abs(distance)<5) tall.value=!tall.value
  else if(projected>height*(tall.value ? .36 : .2)) close()
  else if(Math.abs(projected)>45) tall.value=projected<0
  offset.value=0
}
watch(open, async value => {
  if (!value) { dragging.value=false; tall.value = false; offset.value = 0; return }
  await nextTick()
  panel.value?.focus({preventScroll:true})
})
const query = ref('')
const selection = ref<string[] | null>(null)
const keys = queueKeys(selection, e => emit('edit',e), () => context?.undo?.())
const locate = ref(0)
const rows = ref<InstanceType<typeof QueueRows>>()
const tools = ref<InstanceType<typeof QueueToolbar>>()
async function reveal(id:string) {
  open.value = true
  query.value = ''
  selection.value = null
  await nextTick()
  tools.value?.resetSearch()
  await rows.value?.reveal(id)
}
defineExpose({ reveal, toggle: () => { open.value = !open.value } })
watch(open, value => { if (!value) { selection.value = null; query.value = '' } })
watch(open, value => emit('visible', value))
const tracks = computed<Track[]>(() => props.queue.length
  ? props.order.map(i => props.queue[i])
  : [{ id: props.song.id, name: props.song.name, artists: props.song.ar_name }])

function dismiss(event: Event) {
  if (props.drawer && window.innerWidth >= 1200) return
  if (event.target instanceof Element && event.target.closest('.queue-action-menu,.queue-undo,.phone-sheet')) return
  if (!root.value?.contains(event.target as Node) && !panel.value?.contains(event.target as Node)) open.value = false
}
function close() {
  open.value = false
  trigger.value?.focus({ preventScroll: true })
}
function escape(event: KeyboardEvent) {
  if (!document.querySelector('.phone-sheet[open]') && !event.defaultPrevented && event.key === 'Escape') {
    event.preventDefault()
    close()
  }
}
watch(open, (visible, _, cleanup) => {
  if (!visible) return
  const viewport=window.visualViewport
  const scroll=window.scrollY
  let reduced=false
  function adjust(){
    if(!viewport || !phone.value || !panel.value || viewport.scale!==1) return
    const keyboard=window.innerHeight-viewport.height>100
    const style=panel.value.style
    style.maxHeight=keyboard?Math.max(140,viewport.height-6)+'px':''
    style.bottom=keyboard?Math.max(0,window.innerHeight-viewport.height-viewport.offsetTop)+'px':''
    style.top=keyboard?'auto':''
    if(reduced && !keyboard) window.scrollTo({top:scroll,behavior:'instant'})
    reduced=keyboard
  }
  viewport?.addEventListener('resize',adjust)
  viewport?.addEventListener('scroll',adjust)
  cleanup(()=>{
    viewport?.removeEventListener('resize',adjust)
    viewport?.removeEventListener('scroll',adjust)
    if(reduced) window.scrollTo({top:scroll,behavior:'instant'})
  })
  document.addEventListener('pointerdown', dismiss)
  document.addEventListener('focusin', dismiss)
  document.addEventListener('keydown', escape)
  cleanup(() => {
    document.removeEventListener('pointerdown', dismiss)
    document.removeEventListener('focusin', dismiss)
    document.removeEventListener('keydown', escape)
  })
})
useQueueFollow(list, () => props.song.id, () => open.value, query, selection, locate)
</script>

<template>
  <div ref="root" class="mini-queue">
    <button ref="trigger" type="button" class="queue-trigger" aria-label="播放队列" :title="'播放队列 · ' + tracks.length + ' 首'"
      :aria-expanded="open" :aria-controls="open ? panelId : undefined" @click="open = !open">
      <OrderedListOutlined /><small :key="tracks.length" class="queue-tally">{{ tracks.length }}</small>
    </button>
    <Teleport :to="drawer ? 'dialog.listening-stage[open]' : 'body'" :disabled="!drawer && !phone">
    <div v-if="open && phone" class="sheet-shade" @pointerdown.stop.prevent="close"></div>
    <Transition :name="drawer ? 'drawer' : 'queue-pop'">
      <section v-if="open" ref="panel" :class="{drawer: !!drawer, sheet:phone, tall}" :style="phone && dragging ? {height:Math.max(90,height-offset)+'px',transition:'none'} : undefined" :id="panelId" class="queue-panel" aria-label="播放队列" tabindex="-1" @keydown="keys">
        <button v-if="phone" class="handle" :aria-label="tall?'缩小队列':'展开队列'" @pointerdown="grab" @pointermove="pull" @pointerup="release" @pointercancel="dragging=false;offset=0" @click="$event.detail===0 && (tall=!tall)"></button>
        <header><strong>播放队列</strong><span>{{ tracks.length }} 首</span>
          <button type="button" aria-label="收起队列" @click="close"><CloseOutlined /></button>
        </header>
        <QueueToolbar :playing="playing" ref="tools" v-model:selection="selection" v-model="query" :tracks="tracks" :id="song.id" :source="source"
          @locate="locate++" @edit="emit('edit',$event)" />
        <div ref="list" class="queue-list">
          <QueueRows ref="rows" v-model:selection="selection" :tracks="tracks" :id="song.id" :playing="playing" :query="query"
            @select="emit('select',$event)" @toggle="emit('toggle')" @edit="emit('edit',$event)" />
        </div>
        <QueueBatch v-model="selection" @edit="emit('edit',$event)" />
      </section>
    </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
@media(prefers-reduced-motion:no-preference){
  .queue-tally { display:inline-block; animation:queue-tick .32s ease-out }
  @keyframes queue-tick { 45% { transform:translateY(-2px) scale(1.2); color:var(--primary) } }
}
.mini-queue { position: relative; }
button { border: 0; background: transparent; color: var(--text-2); cursor: pointer; padding: 0; }
.queue-trigger, header button { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 50%; font-size: 16px; }
button:hover, .queue-trigger[aria-expanded=true] { background: var(--primary-a10); color: var(--primary); }
.queue-panel {
  position: absolute; right: -14px; bottom: calc(100% + 30px); width: min(360px, 90vw);
  border: 1px solid var(--border); border-radius: 16px; background: var(--surface-raised);
  padding: 0 10px 10px; box-shadow: 0 14px 46px #0003; color: var(--text-strong);
}
header { display: flex; align-items: center; gap: 9px; padding: 10px 0 10px 10px; }
header strong { font-size: 16px; }
header > span { color:var(--text-2); font-size:12px; padding:2px 9px; background:var(--primary-a10); border-radius:18px; }
header button { margin-left: auto; font-size: 16px; }
.queue-list { position: relative; max-height: min(378px, 100dvh - 280px); overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: var(--border) transparent; }
.queue-trigger { display:flex; justify-content:center; width:auto; min-width:42px; gap:4px; border-radius:12px; }
.queue-trigger small { font-size:11px; font-variant-numeric:tabular-nums; }
.drawer.queue-panel {
  position:absolute; inset:12px 12px 12px auto; z-index:10;
  display:flex; flex-direction:column; padding:10px; width:min(380px, 100vw - 24px);
  background:color-mix(in srgb,var(--surface-raised) 94%,transparent); backdrop-filter:blur(24px);
}
.drawer .queue-list { max-height:none; min-height:0; flex:1; }
.drawer-enter-active,.drawer-leave-active { transition:transform .24s ease,opacity .2s; }
.drawer-enter-from,.drawer-leave-to { transform:translateX(100%); opacity:0; }
.queue-pop-enter-active, .queue-pop-leave-active { transition: opacity .18s, translate .18s; }
.queue-pop-enter-from, .queue-pop-leave-to { opacity: 0; translate: 0 6px; }
@media (max-width: 800px) {
  .mini-queue { position: static; }
  .queue-panel { inset: auto 10px calc(100% + 12px) auto; width: min(360px, 100vw - 20px); }
  .queue-list { max-height: min(378px, 54dvh, 100dvh - 280px - env(safe-area-inset-bottom)); }
}
.queue-list { max-height: min(378px, 100dvh - 260px - env(safe-area-inset-bottom)); }
.queue-trigger[aria-expanded=true] { background:var(--primary-a15); box-shadow:inset 0 0 0 1px var(--primary); }
.queue-panel:not(.drawer):has(.batch-bottom) .queue-list { max-height:min(348px,100dvh - 318px); }
header button { width:36px; height:36px; border-radius:50%; background:transparent; }
.queue-list { scrollbar-color:transparent transparent; }
.queue-list:is(:hover,:focus-within) { scrollbar-color:var(--border) transparent; }
.queue-list { mask-image:linear-gradient(transparent,#000 5px,#000 calc(100% - 6px),transparent); padding-block:5px; }
.sheet-shade { position:fixed; inset:0; background:#05081080; z-index:1050; }
:global(html:has(.queue-panel.sheet)) { overflow:hidden; }
.queue-panel.sheet {
  position:fixed; inset:auto 0 0; width:100%; height:min(76dvh,760px); max-height:96dvh;
  display:flex; flex-direction:column; background:var(--surface-raised); border-radius:22px 22px 0 0;
  padding:0 12px max(10px,env(safe-area-inset-bottom)); z-index:1051; transition:height .23s ease;
  box-sizing:border-box; overscroll-behavior:contain; animation:rise .2s ease-out;
}
@keyframes rise { from { translate:0 50px; opacity:0; } }
.queue-panel.sheet.tall { height:96dvh; }
.sheet header { padding-block:0 4px; }
.sheet .handle { width:100%; height:26px; flex:none; touch-action:none; display:grid; place-items:center; }
.sheet .handle::before { content:''; width:40px; height:4px; border-radius:4px; background:var(--border-2); }
.queue-panel.sheet .queue-list,.queue-panel.sheet:has(.batch-bottom) .queue-list { max-height:none; min-height:0; flex:1; }
@media(prefers-reduced-motion:reduce) { .queue-panel.sheet { animation:none; transition:none; } }
@media(orientation:landscape) and (max-height:560px) {
  .queue-panel.sheet,.queue-panel.drawer { position:fixed; inset:0 0 0 auto; width:min(390px,66vw); height:100dvh; max-height:100dvh; display:flex; flex-direction:column; padding:8px max(14px,env(safe-area-inset-right)) max(8px,env(safe-area-inset-bottom)) 14px; border-radius:18px 0 0 18px; animation:side .22s ease-out }
  .queue-panel .handle { display:none }
  .queue-panel .queue-list { flex:1; min-height:0; max-height:none }
  @keyframes side { from { translate:100% 0 } }
}

</style>
