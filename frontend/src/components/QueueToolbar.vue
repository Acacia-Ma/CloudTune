<script setup lang="ts">
import { useBack } from '../utils/mobileBack'
import { queueContext } from '../utils/playerContext'
import { computed, ref, inject, watchEffect, nextTick, watch } from 'vue'
import { ThunderboltOutlined, AimOutlined, MoreOutlined, SearchOutlined } from '@ant-design/icons-vue'
import type { Track } from '../types/music'
import type { QueueEdit } from '../utils/playQueue'

const props = defineProps<{ playing?: boolean; tracks: Track[]; id: Track['id']; source?: string }>()
const query = defineModel<string>({ required: true })
const emit = defineEmits<{ locate: []; edit: [QueueEdit] }>()
const menu = ref(false)
const sources = ref(false)
const searching = ref(false)
const selection = defineModel<string[] | null>('selection', { default:null })
useBack(() => menu.value, () => { menu.value = false }, 74)
useBack(() => !!selection.value, () => { selection.value = null }, 72)
useBack(() => searching.value, search, 70)
const matching = computed(() => {
  const term = query.value.trim().toLowerCase()
  return props.tracks.filter(t => (!term ||
    [t.name,t.artists || t.artist_string,t.album].some(text => text?.toLowerCase().includes(term)))).map(t => String(t.id))
})
const eligible = computed(() => matching.value.filter(id => id !== String(props.id)))
watch(eligible, ids => {
  if (!selection.value) return
  const valid = new Set(ids)
  if (!ids.length) selection.value = null
  else if (selection.value.some(id => !valid.has(id))) selection.value = selection.value.filter(id => valid.has(id))
})
function locateCurrent() {
  menu.value = searching.value = false
  query.value = ''
  emit('locate')
}
function search() {
  menu.value = false
  query.value = ''
  searching.value = !searching.value
  if (!searching.value) nextTick(() => controls.value?.closest<HTMLElement>('.queue-panel,.listen-queue')?.focus({preventScroll:true}))
  if (searching.value) nextTick(() => controls.value?.querySelector('input')?.focus())
}
const replacing = computed(() => props.tracks.slice(index.value + 1).filter(t => t.origin !== 'manual' && t.origin !== 'next').length)
const index = computed(() => props.tracks.findIndex(t => String(t.id) === String(props.id)))
const context = inject(queueContext, null)
const radio = computed(() => context?.radio.value)
const controls = ref<HTMLElement>()
const pinned = ref(false)
const mobileTotal=computed(()=>{
  const {total,missing}=totals.value
  const count=props.tracks.length+' 首'
  if(!total || missing || props.tracks.some(t=>t.failed)) return count
  return total<60 ? '共 '+durationText(total) : '约 '+Math.round(total/60)+' 分钟'
})
const openAbove = ref(false)
function toggleMenu(source = false) {
  const wasOpen = menu.value && sources.value === source
  sources.value = source
  const bar = controls.value
  if (bar) {
    const rect = bar.getBoundingClientRect()
    openAbove.value = !!bar.closest('.queue-panel:not(.drawer)') && rect.top > innerHeight - rect.bottom
  }
  menu.value = !wasOpen
}
const current = computed(() => props.tracks[index.value])
const times = computed(() => props.tracks.map((t, i) =>
  i === index.value && context?.duration.value ? context.duration.value : (t.durationMs ?? 0) / 1000))
const elapsed = computed(() => Math.floor(context?.elapsed.value ?? 0))
function durationText(seconds: number) {
  const whole = Math.max(0, Math.round(seconds))
  const h = Math.floor(whole / 3600)
  const m = Math.floor(whole / 60) % 60
  const s = whole % 60
  return [h && h + ' 小时', m && m + ' 分', s && s + ' 秒'].filter(Boolean).join(' ') || '0 秒'
}
const totals = computed(() => {
  let total = 0, remaining = 0, missing = 0
  times.value.forEach((time, i) => {
    if (props.tracks[i].failed) return
    if (!Number.isFinite(time) || time <= 0) { missing++; return }
    total += time
    if (i >= index.value) remaining += time
  })
  return { total, remaining, missing }
})
const playableSummary = computed(() => {
  const { total, remaining, missing } = totals.value
  if (!total) return props.tracks.length ? '队列时长暂缺' : ''
  if (missing) return '已知时长 ' + durationText(total) + ' · ' + missing + ' 首时长未知'
  const label = '总时长 ' + durationText(total)
  if (index.value < 0 || context?.mode.value === '单曲循环') return label
  return label + ' · 本轮剩余 ' + durationText(remaining - (current.value?.failed ? 0 : elapsed.value))
})
const summary = computed(() => {
  const failed = props.tracks.filter(t => t.failed).length
  const label = radio.value?.mode === 'artist' ? playableSummary.value.replace('总时长', '当前队列总时长') : playableSummary.value
  return failed ? label + ' · ' + failed + ' 首不可用' : label
})
const brief = computed(() => {
  const {total,remaining,missing} = totals.value
  if ((!total || missing) && index.value >= 0 && context?.mode.value !== '单曲循环') {
    const count = props.tracks.slice(index.value).filter(t=>!t.failed).length
    return (radio.value?.mode==='artist'?'当前队列':'本轮') + '剩余 ' + count + ' 首'
  }
  if (!total || missing) return summary.value
  const repeat = context?.mode.value === '单曲循环' || index.value < 0
  const seconds = Math.max(0,Math.round(repeat ? total : remaining - (current.value?.failed ? 0 : elapsed.value)))
  const pad = (n:number) => String(n).padStart(2,'0')
  const failed = props.tracks.filter(t => t.failed).length
  return (repeat ? '总计 ' : radio.value?.mode==='artist' ? '当前队列剩余 ' : '剩余 ') + Math.floor(seconds/3600) + ':' + pad(Math.floor(seconds/60)%60) + ':' + pad(seconds%60)
    + (failed ? ' · ' + failed + ' 首不可用' : '')
})
defineExpose({resetSearch() { query.value = ''; searching.value = menu.value = false }})
watchEffect(cleanup => {
  const toolbar = controls.value
  pinned.value = false
  if (!toolbar || query.value || !props.tracks.length || !current.value || typeof IntersectionObserver === 'undefined') return
  const parent = toolbar.parentElement
  const root = parent?.querySelector('.queue-list') ?? parent
  const row = root?.querySelector('.queue-item.current')
  if (!root || !row) return
  const margin = root === parent ? -toolbar.offsetHeight : 0
  const observer = new IntersectionObserver(([entry]) => {
    pinned.value = !entry.isIntersecting && entry.boundingClientRect.height > 0
  }, { root, rootMargin: margin + 'px 0px 0px 0px' })
  observer.observe(row)
  cleanup(() => observer.disconnect())
}, { flush:'post' })
function clear(action: 'past' | 'failed' | 'clear') {
  menu.value = false
  emit('edit', { action })
}
function leave(e: FocusEvent) {
  if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) menu.value = false
}
</script>
<template>
  <div ref="controls" class="tools" @focusout="leave" @keydown.esc="menu && ($event.stopPropagation(), menu = false)">
    <div v-if="selection" class="batch">
      <button @click="selection = selection.length === eligible.length ? [] : eligible">{{ selection.length === eligible.length ? '取消全选' : '全选 ' + eligible.length + ' 首' }}</button>
      <small v-if="query" :title="query">筛选「{{ query }}」</small><span>已选 {{ selection.length }} 首</span><button @click="selection = null">取消</button>
    </div>
    <template v-else>
    <button v-if="pinned && !searching && current" class="pinned" title="定位当前歌曲" @click="emit('locate')">
      <img v-if="current.picUrl" :src="current.picUrl" alt="" referrerpolicy="no-referrer">
      <i v-if="playing" class="pulse" aria-label="播放中"></i><span>{{ playing ? "播放中" : "已暂停" }} · {{ current.name }} · {{ current.artists || current.artist_string }}</span><AimOutlined/>
    </button>
    <button v-else-if="!searching && radio" class="source" :aria-expanded="menu && sources" @click="toggleMenu(true)"><ThunderboltOutlined v-if="radio.mode === 'artist'"/> {{ source || '续播方式' }} ▾</button>
    <div v-else-if="!searching" class="source">{{ source || '播放队列' }}</div>
    <label v-else><SearchOutlined/><input type="search" v-model="query" aria-label="在队列中查找" placeholder="歌名、歌手或专辑" @keydown.esc.stop.prevent="search"></label>
    <button aria-label="搜索队列" title="搜索队列" @click="search"><span v-if="searching">×</span><SearchOutlined v-else /></button>
    <button title="定位当前歌曲" aria-label="定位当前歌曲" @click="locateCurrent"><AimOutlined/></button>
    <button title="整理队列" aria-label="整理队列" :aria-expanded="menu && !sources" @click="toggleMenu()"><MoreOutlined/></button>

    <div class="summary" :title="summary"><span class="phone-summary">{{searching?'匹配 '+matching.length+' / '+tracks.length+' 首':context?.mode.value+' · '+mobileTotal}}</span><span v-if="searching" role="status">匹配 {{ matching.length }} / {{ tracks.length }} 首</span><span v-else>{{ index + 1 }}/{{ tracks.length }} · {{ context?.mode.value }}</span><span>{{ brief }}</span><span class="exact">{{ summary }}</span></div>
    <div v-if="!searching && context?.next?.value && context.mode.value!=='单曲循环'" class="next-summary">
      <span>{{ context.mode.value==='随机播放'?'随机下一首':'接下来' }}</span>
      <strong>{{context.next.value.name}}</strong>
      <small>{{context.next.value.origin==='smart'?'智能续播':context.next.value.origin?'手动加入':context.next.value.artists || context.next.value.artist_string}}</small>
    </div>
    <div v-if="radio?.status" class="summary radio-note" :class="{retryable:radio.retry}" role="status">{{ radio.status }}
      <button v-if="radio.retry" class="retry" @click="radio.retry()">重试</button>
    </div>
    <div v-if="menu" class="options" :class="{ above: openAbove, sources }">
      <template v-if="radio && sources">
        <small>本次续播 · 重新推荐或按搜索结果播放将替换后续 {{ replacing }} 首，保留手动点歌。选择「仅播放当前队列」保留全部。</small>
        <button v-for="(name,key) in {artist:'同歌手续播',results:'按搜索结果播放',off:'仅播放当前队列'}" :key="key"
          :disabled="key === 'results' && !radio.canUseResults" :aria-pressed="key === radio.mode"
          @click="menu = false; key !== radio.mode && radio.change(key)">{{ name }} {{ key === radio.mode ? '✓' : '' }}</button>

      </template>
      <template v-else>
      <button :disabled="!eligible.length" @click="selection = []; menu = false">批量管理</button>
      <button v-if="!searching" :disabled="index < 1" @click="clear('past')">清除前面的歌曲</button>
      <button v-if="!searching" :disabled="!tracks.some((t,i) => t.failed && i !== index)" @click="clear('failed')">清除失败歌曲</button>
      <button v-if="!searching" :disabled="tracks.length < 2" @click="clear('clear')">清空其他</button>
      </template>
    </div>
    </template>
  </div>
</template>
<style scoped>
.tools { position:sticky; top:0; z-index:3; display:flex; align-items:center; gap:5px; flex-wrap:wrap; padding:5px 6px 10px; background:var(--surface-raised); color:var(--text-2); font-size:12px; }
.source { width:100%; height:30px; line-height:30px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
label { display:flex; align-items:center; gap:7px; flex:1; min-width:0; border-radius:9px; border:1px solid var(--border); padding:0 10px; }
label:focus-within { border-color:var(--primary); }
input { flex:1; min-width:0; height:32px; color:var(--text-strong); background:transparent; border:none; outline:none; }
button { border:0; background:none; color:inherit; cursor:pointer; border-radius:8px; padding:6px 9px; font-size:16px; }
button:enabled:hover,button[aria-expanded=true] { background:var(--primary-a10); color:var(--primary); }
button:disabled { cursor:default; opacity:.5; }
.options { position:absolute; top:calc(100% - 6px); right:5px; display:grid; padding:5px; border-radius:12px; border:1px solid var(--border); background:var(--surface-raised); box-shadow:var(--shadow-drop); }
.options button { text-align:left; font-size:13px; }
.summary { width:100%; font-variant-numeric:tabular-nums; color:var(--text-3); }
.retry, .options button[aria-pressed=true] { font-size:12px; color:var(--primary); }
.options { z-index:5; min-width:172px; max-height:40vh; overflow:auto; }
.options.above { top:auto; bottom:100%; }
.options small { padding:5px 9px; color:var(--text-3); }
.pinned { display:flex; align-items:center; gap:8px; width:100%; height:30px; padding:3px 6px; background:var(--primary-a10); color:var(--primary); font-size:13px; }
.pulse { width:3px; height:14px; background:currentColor; box-shadow:-5px 3px,5px -2px; margin:0 6px; flex:none }
@media(prefers-reduced-motion:no-preference) { .pulse { animation:queuePulse .65s ease-in-out infinite alternate } }
@keyframes queuePulse { to { transform:scaleY(.4) } }
.pinned img { width:24px; height:24px; border-radius:6px; }
.pinned span:first-of-type { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; flex:1; text-align:left; }
.source,.pinned { flex:1; width:auto; min-width:0; text-align:left; height:32px; font-size:13px; padding:0 5px; }
button.source { color:var(--primary); }
.summary,.batch { display:flex; align-items:center; justify-content:space-between; gap:4px; flex-wrap:wrap; width:100%; padding:0 4px; }
.exact { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
.batch button { font-size:12px; color:var(--primary); padding:6px; }
.batch .remove { color:var(--danger); }
.options.sources { left:0; right:auto; width:min(254px,100%); }
.options small { line-height:1.6; }
label { animation:reveal .18s ease-out; }
@keyframes reveal { from { opacity:0; transform:translateX(6px); } }
button.source { flex:0 1 auto; margin-right:auto; background:var(--primary-a10); border-radius:18px; padding:0 12px; }
.tools > button:not(.source,.pinned) { width:32px; height:32px; display:grid; place-items:center; padding:0; }
.tools { border-bottom:1px solid var(--border); padding-block:6px 10px; margin-bottom:6px; }
.summary { padding-top:4px; }
.batch small { max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.summary { font-variant-numeric:tabular-nums; }
.phone-summary { display:none }
@media(max-width:800px),(orientation:landscape) and (max-height:560px){
  .summary:has(.phone-summary) > :not(.phone-summary),.radio-note:not(.retryable) { display:none }
  .phone-summary { display:block; color:var(--text-2); font-size:12px }

}
@media(max-width:800px),(pointer:coarse) and (max-height:560px) {

  .tools:has(.pinned) > [aria-label="定位当前歌曲"] { display:none }
  .tools .summary .phone-summary { overflow-wrap:anywhere; line-height:1.6 }
}
.next-summary { display:none }
@media(max-width:800px),(pointer:coarse) and (max-height:560px) {
  .tools .next-summary { display:flex; align-items:center; flex:1 0 100%; min-width:0; gap:8px; font-size:12px; color:var(--text-2); padding:3px 5px }
  .next-summary span { color:var(--primary); flex:none }
  .next-summary strong,.next-summary small { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:12px; max-width:50% }
  .next-summary strong { color:var(--text-strong) }
}
@media(max-height:500px){ .tools .next-summary { display:none } }
</style>
