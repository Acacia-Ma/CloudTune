<script setup lang="ts">
import { motionEnabled } from '../utils/motion'
import { touchTrack } from '../utils/touchTrack'
import TrackMenu from './TrackMenu.vue'
import { queueContext } from '../utils/playerContext'
import { computed, ref, inject, onBeforeUnmount, nextTick, watch } from 'vue'
import { DeleteOutlined, StepForwardOutlined, LoadingOutlined, HolderOutlined, CaretRightOutlined, PauseOutlined, CustomerServiceOutlined } from '@ant-design/icons-vue'
import type { Track } from '../types/music'
import type { QueueEdit } from '../utils/playQueue'
import { formatTime } from '../utils/formatTime'
import { MoreOutlined } from '@ant-design/icons-vue'
import { usePhone } from '../utils/usePhone'
const mobileMenu = usePhone(true)
import QueueActions from './QueueActions.vue'

const popup = ref<InstanceType<typeof TrackMenu>>()
const props = defineProps<{ tracks: Track[]; id: Track['id']; playing: boolean; query?: string }>()
const emit = defineEmits<{ select: [Track]; toggle: []; edit: [QueueEdit] }>()
const current = computed(() => props.tracks.findIndex(t => String(t.id) === String(props.id)))
const artist = (t: Track) => t.artists || t.artist_string || '未知歌手'
function parts(text:string) {
  const term = props.query?.trim().toLowerCase()
  if (!term) return [text]
  const lower = text.toLowerCase()
  const result:string[] = []
  let start = 0
  for (let i = lower.indexOf(term); i !== -1; i = lower.indexOf(term,start)) {
    result.push(text.slice(start,i),text.slice(i,i+term.length))
    start = i+term.length
  }
  return [...result,text.slice(start)]
}
const rows = computed(() => {
  const term = props.query?.trim().toLowerCase()
  return props.tracks.map((track, index) => ({ track, index })).filter(({ track }) =>
    !term || [track.name, artist(track), track.album].some(text => text?.toLowerCase().includes(term)))
})
const selection = defineModel<string[] | null>('selection', { default:null })
const context = inject(queueContext, null)
const folded = ref(new Set(['已播放']))
try {
  const data = JSON.parse(localStorage.getItem('ct_queue_sections') || 'null')
  if (Array.isArray(data)) folded.value = new Set(data.filter(name => name && name !== '正在播放'))
} catch { /* Local preferences are optional */ }
const sections = computed(() => {
  const flat = props.query || props.tracks.some(t => t.fixedOrder)
  const groups: { name: string; key: string; items: typeof rows.value }[] = []
  for (const row of rows.value) {
    const name = flat ? '' : row.index < current.value ? (row.track.heard ? '已播放' : '之前的曲目') : row.index === current.value ? '正在播放'
      : row.track.origin === 'next' ? '接下来播放' : row.track.origin === 'smart' ? '智能续播' : '手动添加'
    let last = groups[groups.length - 1]
    if (!last || last.name !== name) {
      last = { name, key: name + (groups.some(g => g.name === name) ? row.track.id : ""), items: [] }
      groups.push(last)
    }
    last.items.push(row)
  }
  return groups
})
const single = computed(() => context?.mode.value === '单曲循环')
const expandedRows = computed(() => sections.value.flatMap(g => folded.value.has(g.key) ? [] : g.items))
watch(selection, ids => {
  if (!ids) { anchor = ''; return }
  const picked = new Set(ids)
  for (const group of sections.value) {
    if (group.items.some(r => picked.has(String(r.track.id)))) folded.value.delete(group.key)
  }
})
function fold(key: string) {
  if (selection.value && !folded.value.has(key)) {
    const hiding = new Set(sections.value.find(g => g.key === key)?.items.map(r => String(r.track.id)))
    selection.value = selection.value.filter(id => !hiding.has(id))
  }
  if (folded.value.has(key)) folded.value.delete(key)
  else folded.value.add(key)
  try { localStorage.setItem("ct_queue_sections",JSON.stringify([...folded.value].slice(-40))) } catch { /* Session only */ }
}
const nextIndex = computed(() => context?.next
  ? props.tracks.findIndex(t => String(t.id) === String(context.next?.value?.id))
  : props.tracks.findIndex((t,i) => i > current.value && !t.failed))
let anchor = ''
function choose(track:Track, index:number, e: MouseEvent) {
  if (selection.value || e.ctrlKey || e.metaKey || e.shiftKey) {
    if (index === current.value) return
    const id = String(track.id)
    const selected = selection.value ?? []
    const start = expandedRows.value.findIndex(r => String(r.track.id) === anchor)
    if (e.shiftKey && start >= 0 && selection.value) {
      const end = expandedRows.value.findIndex(r => r.index === index)
      const range = expandedRows.value.slice(Math.min(start,end), Math.max(start,end)+1)
        .filter(r => r.index !== current.value).map(r => String(r.track.id))
      selection.value = [...new Set([...(e.ctrlKey || e.metaKey ? selected : []), ...range])]
    } else {
      anchor = id
      selection.value = selected.includes(id) ? selected.filter(item => item !== id) : [...selected,id]
    }
    if (!selected.length) (e.currentTarget as HTMLElement).closest<HTMLElement>('.listen-queue,.queue-panel')?.focus({ preventScroll:true })
  } else if (index === current.value && !track.failed) emit('toggle')
  else emit('select',track)
}
const flashed = ref<string[]>([])
let timer: ReturnType<typeof setTimeout>
onBeforeUnmount(() => clearTimeout(timer))
async function reveal(id:string) {
  const group = sections.value.find(g => g.items.some(r => String(r.track.id) === id))
  if (!group) return
  folded.value.delete(group.key)
  await nextTick()
  const row = buttons.get(id)
  row?.scrollIntoView?.({block:'center',behavior:motionEnabled()?'smooth':'instant'})
  row?.focus({preventScroll:true})
  flashed.value = [id]
  clearTimeout(timer)
  timer = setTimeout(() => { flashed.value = [] },1600)
}
const buttons = new Map<string,HTMLElement>()
function register(id:string, el:unknown) {
  if (el instanceof HTMLElement) buttons.set(id,el)
  else buttons.delete(id)
}
defineExpose({reveal})
function measure(event:Event) {
  const title = (event.currentTarget as HTMLElement).querySelector('strong')
  if (!title) return
  const extra = title.scrollWidth - title.clientWidth
  title.style.setProperty('--overflow',-extra+'px')
  title.classList.toggle('long',extra > 2)
}
const from = ref(-1)
const position = ref(-1)
function start(event: DragEvent, index: number) {
  if (!event.dataTransfer) return
  event.dataTransfer.effectAllowed = 'move'
  const ids = selection.value?.length ? selection.value : [String(props.tracks[index].id)]
  event.dataTransfer.setData('text/plain',ids.join(','))
  if (ids.length > 1) {
    const badge = document.createElement('div')
    badge.textContent = '移动 ' + ids.length + ' 首歌曲'
    badge.style.cssText = 'position:fixed;top:0;left:0;background:var(--surface-raised);color:var(--primary);padding:10px 16px;border-radius:10px'
    ;((event.target as HTMLElement).closest('dialog') ?? document.body).append(badge)
    event.dataTransfer.setDragImage(badge,10,10)
    setTimeout(() => badge.remove(),0)
  }
  from.value = index
}
function over(event: DragEvent, index: number) {
  if (from.value < 0) return
  event.preventDefault()
  const row = event.currentTarget as HTMLElement
  const rect = row.getBoundingClientRect()
  position.value = index + Number(event.clientY > rect.top + rect.height / 2)
  const pane = row.closest<HTMLElement>('.listen-queue,.queue-list')
  if (!pane) return
  const bounds = pane.getBoundingClientRect()
  const edge = event.clientY - bounds.top < 44 ? -1 : bounds.bottom - event.clientY < 44 ? 1 : 0
  if (edge) pane.scrollBy?.({top:edge * 44,behavior:motionEnabled()?'smooth':'instant'})
}
function end() { from.value = position.value = -1 }
function drop() {
  const to = position.value - Number(position.value > from.value)
  const track = props.tracks[from.value]
  if (track && position.value >= 0) {
    const ids = selection.value?.length ? [...selection.value] : [String(track.id)]
    if (selection.value?.length) {
      emit('edit',{action:'moveMany', ids, to:position.value})
      selection.value = null
    } else if (to >= 0 && to !== from.value) emit('edit',{action:'move',track,to})
    flashed.value = ids
    clearTimeout(timer)
    timer = setTimeout(() => { flashed.value = [] },850)
  }
  end()
}
const swiped = ref('')
const sliding = ref('')
const distance = ref(0)
let raf=0
const lifting=ref(false)
let lifted:HTMLElement | null=null
let fingerY=0, grabOffset=0
let dragRows:HTMLElement[]=[]
let dragOffset=0
function resetDrag() {
  cancelAnimationFrame(raf)
  lifting.value=false
  lifted?.style.removeProperty('translate')
  lifted=null
  dragRows=[]
  end()
}
function dragFrame() {
  const pane=lifted?.closest<HTMLElement>('.queue-list,.listen-queue')
  if(!lifted || !pane) return
  const bounds=pane.getBoundingClientRect()
  const edge=Math.min(60,bounds.height/4)
  const speed=(distance:number)=>Math.round(12*Math.min(1,Math.max(0,1-distance/edge))**2)
  pane.scrollTop+=speed(bounds.bottom-fingerY)-speed(fingerY-bounds.top)
  const rect=lifted.getBoundingClientRect()
  dragOffset+=fingerY-rect.top-grabOffset
  let nearest=Infinity
  let target:HTMLElement | undefined
  let after=false
  for(const row of dragRows) {
    const box=row.getBoundingClientRect()
    const delta=fingerY-box.top-box.height/2
    if(Math.abs(delta)>=nearest) continue
    nearest=Math.abs(delta)
    target=row
    after=delta>0
  }
  if(target) position.value=props.tracks.findIndex(t=>String(t.id)===target.dataset.id)+Number(after)
  lifted.style.translate='0 '+dragOffset+'px'
  raf=requestAnimationFrame(dragFrame)
}
function retract(e:Event) {
  if(swiped.value && !(e.target as Element).closest('.swipe-remove')) swiped.value=''
}
watch(swiped,id=>{
  document.removeEventListener('pointerdown',retract,true)
  if(id) document.addEventListener('pointerdown',retract,true)
})
onBeforeUnmount(()=>{
  document.removeEventListener('pointerdown',retract,true)
  resetDrag()
})
watch([() => props.query, selection, () => props.tracks], () => { swiped.value = ''; resetDrag() })
const touch = touchTrack({
  progress(dx,row) {
    if(selection.value || row.classList.contains('current')) return
    sliding.value=row.dataset.id!
    distance.value=Math.min(76,Math.max(0,-dx))
  },
  finish(){ sliding.value='' },
  swipe(dir, row) {
    swiped.value = dir === 1 && !selection.value && !row.classList.contains('current') ? row.dataset.id! : ''
  },
  hold(row,y) {
    swiped.value = ''
    if (props.query || selection.value) return
    from.value = props.tracks.findIndex(t => String(t.id) === row.dataset.id)
    const pane=row.closest('.queue-list,.listen-queue')
    dragRows=Array.from(pane?.querySelectorAll<HTMLElement>('.queue-item:not([hidden])') ?? []).filter(item=>item!==row)
    dragOffset=0
    lifted=row
    lifting.value=true
    fingerY=y
    grabOffset=y-row.getBoundingClientRect().top
  },
  move(_,y) {
    if(!lifted) return
    fingerY=y
    cancelAnimationFrame(raf)
    dragFrame()
  },
  drop:() => { if (from.value >= 0) drop() }, cancel:resetDrag,
})
</script>

<template>
  <TrackMenu ref="popup" queue :order="tracks" @move="(track,action)=>emit('edit',{action,track})" :current="id" :playing="playing"
    @play="String($event.id) === String(id) && !$event.failed ? emit('toggle') : emit('select',$event)"
    @next="emit('edit',{action:'next',track:$event})" @remove="emit('edit',{action:'remove',track:$event})"/>
  <p v-if="!rows.length" class="empty">没有匹配的曲目</p>
  <template v-for="group in sections" :key="group.key">
    <button v-if="group.name && group.name !== '正在播放'" class="section" :aria-expanded="!folded.has(group.key)" @click="fold(group.key)">
      {{ folded.has(group.key) ? '▸' : '▾' }} {{ group.name }} · {{ group.items.length }}
    </button>
  <div v-for="{track,index} in group.items" :hidden="folded.has(group.key)" :key="track.id" class="queue-item" :style="sliding===String(track.id) || swiped===String(track.id) ? {'--pull':(sliding===String(track.id)?distance:76)+'px'} : undefined" v-on="touch" :data-sorting="from >= 0" @contextmenu="from>=0 ? $event.preventDefault() : !selection && popup?.open($event,track)" :data-id="track.id"
    :class="{ lifted:lifting && from===index, current: index === current, flash: flashed.includes(String(track.id)), dragging: from === index || (from >= 0 && selection?.includes(String(track.id))), before: position === index, after: position === tracks.length && index === tracks.length - 1 }"
    @dragover="over($event,index)" @drop.prevent="drop" @dragend="end">
    <span v-if="selection && index === current" class="locked" />
    <input v-else-if="selection" type="checkbox" :checked="selection.includes(String(track.id))" @click="choose(track,index,$event)" :value="String(track.id)" :disabled="index === current" :aria-label="'选择 ' + track.name" />
    <span v-if="tracks.length > 1 && !query && (!selection || selection.includes(String(track.id)))" class="grip" draggable="true" @dragstart="start($event,index)" title="拖动排序"><HolderOutlined /></span>
    <span v-else-if="selection && !query" class="grip-space" />
    <button type="button" class="queue-track listen-queue-row" :ref="el => register(String(track.id),el)" @mouseenter="measure" @focus="measure" :class="{active:index === current}"
      :aria-current="index === current" :aria-pressed="selection ? selection.includes(String(track.id)) : index === current" :disabled="!!selection && index === current"
      :aria-label="(selection ? '选择：' : '播放队列歌曲：') + track.name"  :title="track.failed ? (track.failure || '点击重试') : index === current && playing ? '暂停' : '播放 · ' + track.name"
      @click="choose(track,index,$event)">
      <span class="art">
        <CustomerServiceOutlined />
        <img v-if="track.picUrl" loading="lazy" referrerpolicy="no-referrer" :src="track.picUrl" alt="" draggable="false" @error="($event.target as HTMLElement).hidden = true">
        <span class="hover-play"><PauseOutlined v-if="playing && index === current" /><CaretRightOutlined v-else /></span>
      </span>
      <span class="listen-queue-copy">
        <strong><span><template v-for="(part,i) in parts(track.name)" :key="i"><mark v-if="i%2">{{ part }}</mark><template v-else>{{ part }}</template></template></span></strong>
        <small><template v-for="(part,i) in parts(artist(track)+(track.album ? ' · '+track.album : ''))" :key="i"><mark v-if="i%2">{{ part }}</mark><template v-else>{{ part }}</template></template></small>
      </span>
      <span :class="{upcoming:!single && index===nextIndex}" class="row-meta">
      <small v-if="String(context?.pending?.value) === String(track.id)" class="pending"><LoadingOutlined /> 解析中</small>
      <small v-else-if="single && index === current && !track.failed">单曲循环</small>
      <span v-else-if="index === current && playing && !track.failed" class="wave" aria-label="正在播放"><i/><i/><i/><i/></span>
      <small v-else-if="track.failed" class="failed" :title="track.failure">点击重试</small>
      <small v-else-if="track.downgraded">标准音质</small>
      <small v-else-if="index === current" aria-label="已暂停"><PauseOutlined /></small>
      <small class="up-next-label" v-else-if="!single && index === nextIndex">下一首</small>
      <small v-else-if="track.origin === 'manual' || track.origin === 'next'">手动</small>
      <small v-if="track.durationMs" class="duration">{{ formatTime(track.durationMs / 1000) }}</small>
      </span>
    </button>
    <span v-if="index === current && context?.duration.value" class="row-progress" :style="{transform:'scaleX('+ Math.min(1,context.elapsed.value/context.duration.value) +')'}"/>
    <div class="quick" v-if="!selection && index !== current">
      <button v-if="!track.failed" title="下一首播放" :aria-label="'下一首播放 ' + track.name" @click="emit('edit',{action:'next',track})"><StepForwardOutlined/></button>
      <button title="移出队列" :aria-label="'移出 ' + track.name" @click="emit('edit',{action:'remove',track})"><DeleteOutlined/></button>
    </div>
    <button v-if="(swiped === String(track.id) || sliding===String(track.id)) && !selection && index !== current" class="swipe-remove" @click="swiped=''; emit('edit',{action:'remove',track})">移除</button>
    <button v-if="!selection && mobileMenu" class="queue-options" :aria-label="'队列操作：'+track.name" @click.stop="popup?.open($event,track)"><MoreOutlined/></button>
    <QueueActions v-else-if="!selection && tracks.length > 1" :track="track" :index="index" :count="tracks.length" :current="index === current" @edit="emit('edit',$event)" />
  </div>
  </template>
</template>

<style scoped>
.section { display:block; border:none; background:none; padding:10px 8px 5px; color:var(--text-2); cursor:pointer; font-size:12px; }
.section:hover { color:var(--primary); }
.queue-item,.queue-track,.grip,.wave { display:flex; align-items:center; }
.queue-item { position:relative; border-radius:11px; padding:2px; color:var(--text-2); margin:2px 0; }
.queue-item:hover { background:var(--primary-a06); }
.current { background:var(--primary-a15); }
.queue-item.current strong,.current small,.queue-track:hover strong { color:var(--primary); }
.queue-track { gap:10px; flex:1; min-width:0; padding:6px 4px; background:none; color:inherit; border:none; text-align:left; cursor:pointer; border-radius:9px; }
.grip { cursor:grab; padding:8px 1px; color:var(--text-3); opacity:.45; }
.grip:hover { opacity:1; }
.dragging { opacity:.45; }
.before { box-shadow:0 -2px var(--primary); }
.after { box-shadow:0 2px var(--primary); }
.art,.hover-play { position:relative; display:grid; place-items:center; }
.art { width:40px; height:40px; flex:none; border-radius:7px; overflow:hidden; background:var(--surface-muted); }
.art img,.hover-play { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; }
.hover-play { opacity:0; color:white; background:#0007; font-size:20px; transition:opacity .15s; }
.queue-track:is(:hover,:focus-visible) .hover-play { opacity:1; }
.listen-queue-copy { min-width:0; display:grid; flex:1; gap:3px; }
strong,small { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
strong { font-size:14px; color:var(--text-strong); }
small,.empty { font-size:12px; color:var(--text-2); }
.failed { color:var(--danger); }
.wave { gap:2px; height:18px; }
.wave i { width:3px; height:16px; background:var(--primary); border-radius:4px; animation:bounce .55s ease-in-out infinite alternate; }
.wave i:nth-child(2) { animation-delay:-.4s; }
.wave i:nth-child(3) { animation-delay:-.2s; }
.wave i:nth-child(4) { animation-delay:-.52s; }
@keyframes bounce { from { transform:scaleY(.3) } to { transform:scaleY(1) } }
@media (prefers-reduced-motion: reduce) { .wave i:nth-child(odd) { height:8px; } }
@media (pointer:coarse) { .grip { display:none; } }
.queue-item:not(:hover,:focus-within) :deep(.queue-options) { opacity:.68; }
.pending, input { color:var(--primary); accent-color:var(--primary); }
.duration { flex:none; font-variant-numeric:tabular-nums; }
@media (hover:hover) and (pointer:fine) {
  .queue-item:not(:hover,:focus-within) .grip,
  .queue-item:not(:hover,:focus-within) :deep(.queue-options) { opacity:0; }
}
.queue-item { user-select:none; margin:4px 0; padding:4px 2px; }
.queue-item.current { background:linear-gradient(105deg,var(--primary-a15),var(--primary-a06)); }
.current .art { box-shadow:0 3px 12px var(--primary-a15); }
.current .listen-queue-copy small { color:var(--text-2); }
.row-progress { position:absolute; bottom:0; left:4%; width:92%; height:2px; background:var(--primary); opacity:.6; transform-origin:left; }
.quick { display:none; }
.locked { width:13px; }
.grip-space { width:16px; }
@media(pointer:coarse) { .grip-space { display:none; } }
@media (hover:hover) and (pointer:fine) {
  .quick { position:absolute; display:flex; right:36px; opacity:0; pointer-events:none; transition:opacity .16s; }
  .queue-item:is(:hover,:focus-within) .quick { opacity:1; pointer-events:auto; }
  .queue-item:is(:hover,:focus-within):has(.quick) .row-meta { opacity:0; }
  .queue-track:is(:hover,:focus-visible) strong.long { text-overflow:clip; }
  .queue-track:is(:hover,:focus-visible) strong.long span { display:inline-block; animation:slideTitle 4s ease-in-out .65s infinite alternate; }
  @keyframes slideTitle { 0%,12% { transform:none } 88%,100% { transform:translateX(var(--overflow)); } }
  .quick button { background:none; border:0; color:var(--text-2); border-radius:8px; padding:7px; cursor:pointer; }
  .quick button:hover { background:var(--primary-a10); color:var(--primary); }
  .quick button:last-child:hover { color:var(--danger); }
}
.queue-item.flash { background:var(--primary-a15); box-shadow:inset 0 0 0 1px var(--primary); }
.queue-item { transition:background-color .2s; }
.queue-item.dragging { opacity:.38; }
.queue-item[data-sorting=true] .quick { display:none; }
.queue-item[data-sorting=true] :deep(.queue-options) { visibility:hidden; }
div.section { color:var(--text-3); cursor:default; }
.queue-item[hidden] { display:none; }
.row-meta { display:flex; align-items:center; justify-content:flex-end; gap:6px; flex:0 0 92px; transition:opacity .16s; font-variant-numeric:tabular-nums; }
.row-meta .duration { flex:none; }
.queue-track { height:52px; }
@media(max-width:540px) { .row-meta { flex-basis:70px; } .row-meta:has(> :nth-child(2)) .duration { display:none; } }
@media(prefers-reduced-motion:reduce) { strong.long span { animation:none !important; } }
mark { color:var(--primary); background:var(--primary-a10); border-radius:3px; }
.queue-item { scroll-margin-block:12px; }
.queue-track:focus-visible { outline:2px solid var(--primary); outline-offset:-2px; }
strong.long { mask-image:linear-gradient(90deg,transparent,#000 5px,#000 calc(100% - 12px),transparent); }
.queue-item { -webkit-touch-callout:none; }
.queue-item > button.queue-options { width:42px; height:44px; color:var(--text-2); background:transparent; border:none; font-size:19px }
.swipe-remove { border:none; border-radius:10px; padding:14px; color:white; background:#bc313d; animation:slide-in .18s ease; }
@keyframes slide-in { from {translate:18px 0; opacity:0;} }

.queue-item.lifted { pointer-events:none; opacity:1; z-index:8; background:var(--surface-raised); box-shadow:0 10px 24px #0004; scale:1.015; }
.queue-item[style*="--pull"] { overflow:hidden; padding-right:var(--pull) }
.queue-item .swipe-remove { position:absolute; top:3px; bottom:3px; right:0; width:72px; translate:calc(76px - var(--pull)) 0; animation:none }
.queue-item:is(.before,.after):not(.lifted)::after { content:''; position:absolute; z-index:10; height:3px; background:var(--primary); left:0; right:0; top:-3px; border-radius:4px; box-shadow:0 0 8px var(--primary-a15) }
.queue-item.after:not(.lifted)::after { top:auto; bottom:-3px }
.row-meta.upcoming small:not(.failed) { color:var(--primary); background:var(--primary-a10); padding:3px 6px; border-radius:8px; white-space:nowrap }
.queue-item.lifted { box-shadow:0 10px 22px #0003; outline:1px solid var(--primary) }
@media (min-height:501px) and (max-width:800px),(pointer:coarse) and (min-height:501px) and (max-height:560px) {
  :global(.queue-panel:has(.next-summary) .up-next-label) { display:none }
  :global(.queue-panel:has(.next-summary) .row-meta .up-next-label + .duration) { display:inline }
}
</style>
