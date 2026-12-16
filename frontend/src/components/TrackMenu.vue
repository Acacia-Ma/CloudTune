<script setup lang="ts">
import { useDownloadPermission } from '../utils/downloadPermission'
const canDownload = useDownloadPermission()
import { usePhone } from '../utils/usePhone'
import MobileSheet from './MobileSheet.vue'
import { inject, ref, nextTick, onBeforeUnmount } from 'vue'
import type { Track } from '../types/music'
import { ArrowDownOutlined, ArrowUpOutlined, PlayCircleOutlined, StepForwardOutlined, PlusOutlined, DeleteOutlined, DownloadOutlined, ProfileOutlined } from '@ant-design/icons-vue'
import { trackMenuKey } from '../utils/playerContext'
const actions = inject(trackMenuKey,null)
function leaveStage() {
  target.value?.closest<HTMLDialogElement>('dialog.listening-stage')?.close()
}
defineProps<{order?:Track[]; queue?:boolean; current?:Track['id']; playing?:boolean; preview?:boolean; pack?:boolean}>()
const emit = defineEmits<{ move:[Track,"up"|"down"]; play:[Track]; append:[Track]; next:[Track]; remove:[Track]; detail:[Track]; download:[Track] }>()
const sorting=ref(false)
const track = ref<Track>()
const root = ref<HTMLDivElement>()
const target = ref<HTMLElement>()
let previous:HTMLElement | null
function dismiss() {
  track.value = undefined
  document.removeEventListener('pointerdown',outside,true)
  document.removeEventListener('scroll',outside,true)
  window.removeEventListener('resize',dismiss)
}
function outside(e:Event) { if (!root.value?.contains(e.target as Node)) dismiss() }
function escape() { dismiss(); previous?.focus({preventScroll:true}) }
async function open(e:MouseEvent,item:Track) {
  if (e.shiftKey) return
  e.preventDefault()
  const row = e.currentTarget as HTMLElement
  previous = row.querySelector('button')
  target.value = row.closest('dialog') ?? document.body
  sorting.value=false
  track.value = item
  if(phone.value) return
  await nextTick()
  const el = root.value
  if (!el) return
  el.style.left = Math.max(8,Math.min(innerWidth-el.offsetWidth-8,e.clientX))+'px'
  el.style.top = Math.max(8,Math.min(innerHeight-el.offsetHeight-8,e.clientY))+'px'
  el.querySelector('button')?.focus({preventScroll:true})
  document.addEventListener('pointerdown',outside,true)
  document.addEventListener('scroll',outside,true)
  window.addEventListener('resize',dismiss)
}
onBeforeUnmount(dismiss)
defineExpose({open})

const phone = usePhone(true)
</script>
<template>
  <Teleport v-if="track && target" :to="target">
    <component :is="phone ? MobileSheet : 'div'" ref="root" :title="phone ? track.name : undefined" @close="dismiss" :class="phone ? undefined : 'track-menu queue-action-menu'" @keydown.esc.stop.prevent="escape" @keydown.stop
      @contextmenu.prevent @focusout="!phone && !root?.contains($event.relatedTarget as Node) && dismiss()">
      <div v-if="phone" class="menu-artist"><img v-if="track.picUrl" :src="track.picUrl" alt="" referrerpolicy="no-referrer"><span>{{track.artists || track.artist_string}}<small>{{track.album}}</small></span></div>
      <div class="track-options" :class="{mobile:phone}" @click.stop="dismiss">
      <strong v-if="!phone">{{ track.name }}</strong>
      <div :class="{shortcuts:phone}">
      <button v-if="queue || preview" @click="emit('play',track)"><PlayCircleOutlined/>{{ String(track.id) === String(current) && playing ? '暂停' : '立即播放' }}</button>
      <button v-if="String(track.id) !== String(current)" @click="emit('next',track)"><StepForwardOutlined/>下一首播放</button>
      <button v-if="canDownload && phone && (!queue || actions)" @click="queue ? actions?.download(track) : emit('download',track)"><DownloadOutlined/>{{(queue?actions?.pack():pack)?'下载 ZIP':'下载音频'}}</button>
      </div>
      <template v-if="phone && order && order.length > 1">
        <button :aria-expanded="sorting" @click.stop="sorting=!sorting"><ArrowUpOutlined/>调整播放顺序 {{sorting?'−':'+'}}</button>
        <div v-if="sorting" class="sort-pair">
        <button v-if="order[0]?.id !== track.id" @click="emit('move',track,'up')"><ArrowUpOutlined/>上移</button>
        <button v-if="order[order.length-1]?.id !== track.id" @click="emit('move',track,'down')"><ArrowDownOutlined/>下移</button></div>
      </template>
      <template v-if="!queue">
        <button :disabled="phone && actions?.inQueue?.(track)" @click="emit('append',track)"><PlusOutlined/>{{phone && actions?.inQueue?.(track)?'已在播放队列':'加入播放队列'}}</button>
        <button @click="emit('detail',track)"><ProfileOutlined/>查看歌曲详情</button>
        <button v-if="canDownload && !phone" @click="emit('download',track)"><DownloadOutlined/>{{ pack ? '下载 ZIP' : '下载音频' }}</button>
      </template>
      <template v-else-if="actions">
        <button @click="leaveStage();actions.detail(track)"><ProfileOutlined/>查看歌曲详情</button>
        <button v-if="canDownload && !phone" @click="actions.download(track)"><DownloadOutlined/>{{ actions.pack() ? '下载 ZIP' : '下载音频' }}</button>
      </template>
      <button v-if="actions" @click="leaveStage();actions.artist(track)"><ProfileOutlined/>查看歌手热门歌曲</button>
      <button v-if="actions && !(phone && actions.noLyrics?.(track))" @click="actions.lyrics(track)"><DownloadOutlined/>下载歌词</button>
      <button v-if="queue && String(track.id) !== String(current)" class="remove" @click="emit('remove',track)"><DeleteOutlined/>移出播放队列</button>
    </div>
    </component>
  </Teleport>
</template>
<style scoped>
.track-menu { position:fixed; z-index:3000; width:190px; padding:6px; border:1px solid var(--border); background:var(--surface-raised); border-radius:14px; box-shadow:var(--shadow-drop); max-height:90vh; overflow:auto; }
strong { display:block; padding:7px 11px; color:var(--text-2); font-size:12px; white-space:nowrap; text-overflow:ellipsis; overflow:hidden; }
button { display:flex; align-items:center; gap:10px; padding:9px 11px; width:100%; background:none; border:0; color:var(--text-strong); border-radius:9px; font-size:14px; cursor:pointer; }
button:hover { background:var(--primary-a10); color:var(--primary); }
.remove { color:var(--danger); }
.track-options:not(.mobile) { display:contents }
.track-options.mobile { display:grid; gap:4px }
.mobile button { display:flex; align-items:center; gap:14px; border:none; color:var(--text-strong); background:transparent; min-height:46px; font-size:15px; padding-inline:10px; border-radius:12px }
.mobile button.remove,.mobile button.remove :deep(.anticon) { color:var(--danger) }
.mobile button:active { background:var(--primary-a10) }
.mobile button :deep(.anticon) { font-size:19px; color:var(--primary) }
.menu-artist { display:flex; gap:12px; align-items:center; color:var(--text-2); font-size:14px; overflow-wrap:anywhere }
.menu-artist img { width:52px; height:52px; border-radius:12px; object-fit:cover }
.menu-artist small { display:block; margin-top:4px }
.track-options:not(.mobile)>div { display:contents }
.shortcuts,.sort-pair { display:flex; gap:8px; margin:8px 0 }
.mobile .shortcuts button,.mobile .sort-pair button { flex:1; background:var(--surface-muted); justify-content:center; font-size:13px; padding:12px 2px; gap:7px }
.mobile .shortcuts button { flex-direction:column }
.mobile button.remove { border-top:1px solid var(--border); border-radius:0; margin-top:4px }
.mobile button:disabled { opacity:.48 }
@media(orientation:landscape) and (pointer:coarse) and (max-height:560px) {
  .track-options.mobile { grid-template-columns:repeat(2,minmax(0,1fr)) }
  .shortcuts,.sort-pair,.mobile button.remove { grid-column:1/-1 }
  .mobile button { font-size:14px; min-height:43px; gap:8px; padding-inline:6px }
  .shortcuts { margin:0 0 4px }
  .mobile .shortcuts button { padding-block:7px }
  .menu-artist img { height:40px; width:40px }
}
</style>
