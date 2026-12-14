<script setup lang="ts">
import VinylDisc from './VinylDisc.vue'
import PlaybackModeIcon from './PlaybackModeIcon.vue'
import { localChoice } from '../utils/playerPrefs'
import { AlignCenterOutlined } from '@ant-design/icons-vue'
import { computed, inject, onBeforeUnmount, ref, shallowRef } from 'vue'
import { CaretRightOutlined, PauseOutlined, StepBackwardOutlined, StepForwardOutlined } from '@ant-design/icons-vue'
import { getCurrentLyricIndex, getLyricLines } from '../utils/lyrics'
import { offsetKey } from '../utils/playerContext'
import type { SongDetails } from '../types/music'
import { formatTime } from '../utils/formatTime'

const fontStep = localChoice('picture_font',['0','-3','-2','-1','1','2','3','4','5','6','7','8'] as const)
function zoom(event:WheelEvent) {
  if (!(event.ctrlKey || event.metaKey) || !event.deltaY) return
  event.preventDefault()
  fontStep.value = String(Math.min(8, Math.max(-3, Number(fontStep.value) - Math.sign(event.deltaY)))) as typeof fontStep.value
}
const layout = localChoice('picture',['standard','lyrics'] as const)
const props = defineProps<{ song:SongDetails; playing:boolean; seconds:number; duration:number; previous:boolean; next:boolean; mode:"one"|"all"|"shuffle"; modeName:string; muted:boolean; colors:Record<string,string> }>()
const emit = defineEmits<{ mode:[]; mute:[]; toggle:[]; adjacent:[offset:-1|1]; seek:[seconds:number] }>()
const api = (window as Window & {documentPictureInPicture?:{requestWindow:(opts:{width:number;height:number})=>Promise<Window>}}).documentPictureInPicture
const win = shallowRef<Window>()
const delay = inject(offsetKey, ref(0))
const lines = computed(() => win.value ? getLyricLines(props.song.lyric || '', '', props.song.yrc) : [])
const line = computed(() => getCurrentLyricIndex(lines.value,(props.seconds-delay.value)*1000))
function keyboard(event:KeyboardEvent) {
  if (event.altKey || event.ctrlKey || event.metaKey || (event.target as HTMLElement)?.closest('input,button')) return
  switch (event.key.toLowerCase()) {
    case ' ': emit('toggle'); break
    case 'm': emit('mute'); break
    case 'arrowleft': if (props.previous) emit('adjacent', -1); break
    case 'arrowright': if (props.next) emit('adjacent', 1); break
    default: return
  }
  event.preventDefault()
}
const cover = computed(() => {
  if (!props.song.pic) return ''
  try { return new URL(props.song.pic, document.baseURI).href } catch { return '' }
})
const error = ref(false)
let disposed = false
async function open() {
  if (!api) return
  if (win.value) { win.value.close(); return }
  try {
    const child = await api.requestWindow({width:360,height:248})
    if (disposed) { child.close(); return }
    const doc = child.document
    doc.title = '云音 · CloudTune'
    // The new document can have about:blank as its URL. Reuse already loaded
    // rules so the controls are styled before the first frame.
    const base = doc.createElement('base')
    base.href = document.baseURI
    doc.head.append(base)
    for (const sheet of Array.from(document.styleSheets)) {
      if (sheet.disabled) continue
      try {
        const css = doc.createElement('style')
        css.textContent = Array.from(sheet.cssRules, rule => rule.cssText).join('\n')
        doc.head.append(css)
      } catch {
        if (!sheet.href) continue
        const link = doc.createElement('link')
        link.rel = 'stylesheet'
        link.href = sheet.href
        doc.head.append(link)
      }
    }
    const attrs = ['data-theme','data-palette','data-custom-accent','style']
    function sync() {
      for (const name of attrs) {
        const value = document.documentElement.getAttribute(name)
        if (value === null) doc.documentElement.removeAttribute(name)
        else doc.documentElement.setAttribute(name,value)
      }
    }
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(document.documentElement,{attributeFilter:attrs})
    child.addEventListener('keydown',keyboard)
    child.addEventListener('pagehide',()=>{
      observer.disconnect()
      child.removeEventListener('keydown',keyboard)
      if (win.value === child) win.value = undefined
    },{once:true})
    win.value = child
    error.value = false
  } catch { error.value = true }
}
defineExpose({open, available:!!api, error, active:computed(()=>!!win.value)})
onBeforeUnmount(()=>{ disposed = true; win.value?.close() })
</script>
<template>
  <Teleport v-if="win" :to="win.document.body">
    <main class="pip" :class="{compact:layout==='lyrics'}" :style="{...colors, '--step': fontStep+'px'}" @wheel="zoom">
      <img v-if="cover" class="ambient" :src="cover" alt="" referrerpolicy="no-referrer">
      <button class="switch-layout" :title="layout==='lyrics'?'标准模式':'极简歌词'" :aria-label="layout==='lyrics'?'标准模式':'极简歌词'" @click="layout=layout==='lyrics'?'standard':'lyrics'"><AlignCenterOutlined/></button>
      <header><VinylDisc class="sleeve" :artwork="cover" :playing="playing"/>
        <div><strong>{{ song.name }}</strong><small>{{ song.ar_name }}</small></div></header>
      <div class="lines" title="Ctrl + 滚轮调整歌词字号">
        <p>{{ lines[line-1]?.text }}</p>
        <p class="now">{{ lines[line]?.text || song.al_name }}</p>
        <p>{{ lines[line+1]?.text }}</p>
      </div>
      <label>{{ formatTime(seconds) }}<input type="range" min="0" :max="duration" :value="seconds" :disabled="!duration" aria-label="播放进度" @change="$emit('seek',($event.target as HTMLInputElement).valueAsNumber)" />{{ formatTime(duration) }}</label>
      <footer>
        <button :aria-label="modeName" :title="modeName" @click="emit('mode')"><PlaybackModeIcon :mode="mode"/></button>
        <button aria-label="上一首" :disabled="!previous" @click="$emit('adjacent',-1)"><StepBackwardOutlined/></button>
        <button :aria-label="playing?'暂停':'播放'" @click="$emit('toggle')"><PauseOutlined v-if="playing"/><CaretRightOutlined v-else/></button>
        <button aria-label="下一首" :disabled="!next" @click="$emit('adjacent',1)"><StepForwardOutlined/></button>
        <button :aria-label="muted?'取消静音':'静音'" @click="emit('mute')"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M3 9h4l5-4v14l-5-4H3z"/>
            <path v-if="muted" d="m16 10 5 5m0-5-5 5"/>
            <path v-else d="M15.5 9a4.5 4.5 0 0 1 0 6M18.5 6a8.5 8.5 0 0 1 0 12"/>
          </svg></button>
      </footer>
    </main>
  </Teleport>
</template>
<style scoped>
button { border:0; background:transparent; color:var(--text-strong); cursor:pointer; padding:7px; border-radius:50%; font-size:17px; }
button:hover,button[aria-pressed=true] { color:var(--primary); background:var(--primary-a10); }
button:disabled { opacity:.4; }
.pip { position:fixed; inset:0; display:grid; grid-template-rows:auto 1fr auto auto; padding:14px 18px; gap:6px; color:var(--text-strong); background:var(--surface-raised); overflow:auto; }
header,footer,label { display:flex; gap:12px; align-items:center; }
header div,input { min-width:0; flex:1; }
strong,small,p { display:block; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
small,label { color:var(--text-2); font-size:12px; }
.sleeve { width:52px; height:52px; --label-size:68%; }
.ambient { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; filter:blur(32px); opacity:.15; z-index:-1; }
.pip { isolation:isolate; }
.lines { min-width:0; align-self:center; }
p { margin:0; line-height:1.7; height:1.7em; color:var(--text-2); font-size:12px; text-align:center; }
.now { font-size:15px; font-weight:650; color:transparent; background-color:var(--primary); background-image:linear-gradient(95deg,var(--wave-start,var(--primary)),var(--wave-end,var(--primary))); background-clip:text; }
footer button:first-child svg { width:18px; height:18px; }
footer button { display:grid; place-items:center; }
@media(max-height:228px) { p:not(.now) { display:none; } }
@media(max-width:305px) { footer,label { gap:3px; } .pip { padding-inline:8px; } }
input { accent-color:var(--primary); }
footer { justify-content:center; }
@media (max-height:190px) { .pip { padding:8px 12px; gap:3px; } .sleeve { width:32px; height:32px; } }
@media (max-height:138px) { .pip { grid-template-rows:1fr auto auto; } header { display:none; } }
footer button:nth-child(3) { background:var(--primary); color:var(--ink-on-fill); width:40px; height:40px; }
.switch-layout { display:grid; place-items:center; width:32px; height:32px; position:absolute; top:8px; right:8px; color:var(--text-2); font-size:14px; }
header { padding-right:32px; }
.compact { grid-template-rows:1fr auto; }
.compact header,.compact label { display:none; }
.compact .lines { padding:0 25px; }
.pip { grid-template-columns:minmax(0,1fr); }
.pip .now {
  display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; height:auto;
  white-space:normal; overflow-wrap:anywhere; line-height:1.32;
  font-size:calc(clamp(15px,4.2vw,22px) + var(--step));
}
.compact .now { font-size:calc(clamp(16px,5vw,26px) + var(--step)); }
footer,label,.switch-layout { transition:opacity .24s ease; }
.pip:not(:hover):not(:has(:focus-visible)) :is(footer,label,.switch-layout) { opacity:.62; }
@media(max-height:280px) {
  .pip:not(.compact) { padding-block:9px; gap:4px; }
  .pip:not(.compact) p:not(.now) { height:1.4em; line-height:1.4; }
}
@media(max-height:248px) { .pip:not(.compact) .sleeve { width:40px; height:40px; } }
@media(min-height:170px) { .compact p:not(.now) { display:block; } }
@media(max-height:138px) { .lines { padding:0 24px; } }
@media(max-height:105px) { .pip { grid-template-rows:1fr auto; } label { display:none; } }
@media(max-height:82px) { .pip { grid-template-rows:1fr; } .lines { display:none; } .switch-layout { visibility:hidden; } }
</style>
