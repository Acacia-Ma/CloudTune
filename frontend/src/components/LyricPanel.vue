<script setup lang="ts">
import { motionEnabled } from '../utils/motion'
import MobileSheet from './MobileSheet.vue'
import { phoneLanguage, phoneSize } from '../utils/playerPrefs'
import { usePhone } from '../utils/usePhone'
import { ktvPalettes, ktvColors } from '../utils/ktvPalette'
import { scrubbingKey, paletteKey, offsetKey } from '../utils/playerContext'
import { inject, computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { getCurrentLyricIndex, getLyricLines, getPlainLyrics } from '../utils/lyrics'

const props = withDefaults(defineProps<{
  defaultSize?: number
  lyric: string
  translation?: string
  yrc?: string
  currentTime: number
  twoLine?: boolean
  focusLyrics?: boolean
  ktvPalette?: string
  ktvColor?: string
  ktvEndColor?: string
}>(), {
  defaultSize: 16,
  translation: '',
  yrc: '',
  twoLine: true,
  ktvPalette: 'sea',
  ktvColor: '',
  ktvEndColor: '#62edac',
})

const emit = defineEmits<{ seek: [seconds: number] }>()

const box = ref<HTMLElement | null>(null)
const scrubbing=inject(scrubbingKey,ref(false))
function resetLyrics(){
  fontSize.value=16
  language.value='双语'
  delay.value=0
  setPalette?.('sea','','#62edac')
}
const browsing = ref(false)
const phone = usePhone(true)
const desktopSize = ref(props.defaultSize)
const fontSize = computed({
  get:()=>phone.value ? Number(phoneSize.value) : desktopSize.value,
  set:(n:number)=>{ if(phone.value) phoneSize.value=String(n) as typeof phoneSize.value; else desktopSize.value=n }
})
const settings = ref(false)
const setPalette = inject(paletteKey)
const palettes = computed(()=>[...ktvPalettes,{ key:'custom', label:'自定义', ...ktvColors('custom',props.ktvColor,props.ktvEndColor) }])
defineExpose({ openSettings:()=>{ settings.value=true } })
const firstVisible = ref(true)
const lastVisible = ref(true)

function updateEdges() {
  const pane = box.value
  if (!pane) return
  firstVisible.value = pane.scrollTop <= 2
  lastVisible.value = pane.scrollHeight - pane.clientHeight - pane.scrollTop <= 2
}

function timestamp(ms: number) {
  const seconds = Math.floor(ms / 1000)
  return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':')
}
const returnButton = ref<HTMLButtonElement | null>(null)
const returnVisible = ref(false)
watch(returnButton, (button, _, onCleanup) => {
  returnVisible.value = false
  if (!button || typeof IntersectionObserver === 'undefined') return
  const observer = new IntersectionObserver(([entry]) => {
    returnVisible.value = entry.isIntersecting
  })
  observer.observe(button)
  onCleanup(() => observer.disconnect())
}, { flush: 'post' })
let userScrolling = false

const lyricState = computed(()=>{
  if(!phone.value || props.yrc) return ''
  const text=props.lyric.replace(/[[d:.]+]/g,'').trim()
  if (/^纯音乐[，, ]*请欣赏[。！!]?$/.test(text)) return '纯音乐 · 无人声歌词'
  if (/^(获取歌词失败|歌词加载失败|歌词获取失败)$/.test(text)) return '歌词暂时加载失败'
  return ''
})
const rows = computed(() => lyricState.value ? [] : getLyricLines(props.lyric, props.translation, props.yrc))
const desktopLanguage = ref<'原文' | '双语' | '译文'>('双语')
const language = computed({
  get:()=>phone.value ? phoneLanguage.value : desktopLanguage.value,
  set:(value:typeof phoneLanguage.value)=>{ if(phone.value) phoneLanguage.value=value; else desktopLanguage.value=value }
})
const languages = ['原文', '双语', '译文'] as const
const sample = computed(()=>{
  const line=rows.value[currentIndex.value] || rows.value[0]
  if(!line) return '歌词效果预览'
  if(!line.translation || language.value==='原文') return line.text
  return language.value==='译文' ? line.translation : line.text+' · '+line.translation
})
const translated = computed(() => rows.value.some(line => line.translation?.trim()))
const delay = inject(offsetKey, ref(0))
const clock = computed(() => props.currentTime - delay.value)
const syncOpen = ref(false)
const currentIndex = computed(() => getCurrentLyricIndex(rows.value, clock.value * 1000))
const plainText = computed(() => lyricState.value ? '' : getPlainLyrics(props.lyric))
const lyricStyle = computed(() => {
  const { start, end } = ktvColors(props.ktvPalette, props.ktvColor, props.ktvEndColor)
  return { '--ktv-fill': start, '--ktv-glint': end }
})

function followPosition() {
  const pane = box.value
  const line = pane?.querySelector<HTMLElement>('.lyric-line.active')
  if (!pane || !pane.clientHeight || !line) return null
  const center = line.offsetTop + (line.offsetHeight - pane.clientHeight) / 2
  return Math.max(0, Math.min(center, pane.scrollHeight - pane.clientHeight))
}

let followFrame: number | undefined
let ripple: Animation[] = []
function stopFollowing() {
  if (followFrame !== undefined) cancelAnimationFrame(followFrame)
  followFrame = undefined
  for (const effect of ripple) effect.cancel()
  ripple = []
}
onBeforeUnmount(stopFollowing)
function noteUserScroll() {
  stopFollowing()
  userScrolling = true
}

const previewTime=ref('')
const previewRow=ref(-1)
function onScroll() {
  updateEdges()
  if (!userScrolling || !box.value) return
  const target = followPosition()
  if (target !== null) browsing.value = Math.abs(box.value.scrollTop - target) > 32
  if (phone.value && browsing.value) {
    const pane=box.value
    const rect=pane.getBoundingClientRect()
    const hit=document.elementFromPoint?.(rect.left+rect.width/2,rect.top+rect.height/2)
    const row=hit && pane.contains(hit) ? hit.closest<HTMLElement>('.lyric-line') : null
    previewTime.value=row?.dataset.time || ''
    previewRow.value=Number(row?.dataset.lyricIndex ?? -1)
  }
}

function followCurrent() {
  stopFollowing()
  userScrolling = false
  browsing.value = false
  const top = followPosition()
  if (top !== null) box.value?.scrollTo?.({ top, behavior: 'instant' })
}

// A single clock keeps the scroll and trailing lines in sync on short phrases.
function advanceLine(index: number) {
  const pane = box.value
  const top = followPosition()
  if (!pane || top === null || !motionEnabled() || !pane.scrollTo) return followCurrent()
  stopFollowing()
  const start = pane.scrollTop
  const distance = top - start
  if (Math.abs(distance) < 1) return
  const gap = (rows.value[index + 1]?.time ?? Infinity) - rows.value[index].time
  const duration = Math.min(phone.value ? 330 : 410, gap * .65)
  if (duration < 100) return followCurrent()
  let row = pane.querySelector('.lyric-line.active')?.parentElement?.nextElementSibling
  const lag = Math.min(phone.value ? 3 : 5, Math.abs(distance) * .09) * Math.sign(distance)
  for (let i = 1; row?.animate && i <= (phone.value ? 2 : 3); i++, row = row.nextElementSibling) {
    ripple.push(row.animate([{ translate:'0 0' }, { translate:'0 ' + lag * i + 'px', offset:.35 }, { translate:'0 0' }],
      { duration:duration * (.76 + i * .08), easing:'ease-in-out' }))
  }
  const began = performance.now()
  const tick = (now: number) => {
    const t = Math.max(0, Math.min(1, (now - began) / duration))
    pane.scrollTo({ top:start + distance * (1 - (1 - t) ** 3), behavior:'instant' })
    followFrame = t < 1 ? requestAnimationFrame(tick) : undefined
  }
  followFrame = requestAnimationFrame(tick)
}

function wordProgress(time: number, duration: number, now: number): number {
  if (duration <= 0) return now >= time ? 100 : 0
  return Math.max(0, Math.min(100, (now - time) / duration * 100))
}

function setWordProgress(word: HTMLElement, progress: number) {
  const bounded = Math.max(0, Math.min(100, progress))
  word.style.setProperty('--word-progress', `${bounded.toFixed(1)}%`)
  word.classList.toggle('word-sung', bounded >= 100)
  word.classList.toggle('word-active', bounded > 0 && bounded < 100)
}

function lineStyle(index: number): Record<string, string> {
  return {
    '--line-progress': currentIndex.value >= 0 && index <= currentIndex.value ? '100%' : '0%',
  }
}

function seekLine(index: number) {
  const line = rows.value[index]
  if (line) {
    userScrolling=false
    browsing.value=false
    emit('seek', Math.max(0, line.time / 1000 + delay.value))
    nextTick(()=>followCurrent())
  }
}

function updateActiveWords(seconds: number) {
  const activeLine = box.value?.querySelector<HTMLElement>('.lyric-line.word-timed.active')
  if (!activeLine) return
  const words = activeLine.querySelectorAll<HTMLElement>('.lyric-word')
  for (const word of words) {
    const start = Number(word.dataset.wordTime)
    const duration = Number(word.dataset.wordDuration)
    setWordProgress(word, wordProgress(start, duration, seconds * 1000))
  }
}

function resetWordsForCurrentLine(seconds: number) {
  const container = box.value
  if (!container) return
  const lines = container.querySelectorAll<HTMLElement>('.lyric-line.word-timed')
  lines.forEach((line) => {
    const index = Number(line.dataset.lyricIndex)
    const words = line.querySelectorAll<HTMLElement>('.lyric-word')
    words.forEach((word) => {
      if (index < currentIndex.value) setWordProgress(word, 100)
      else setWordProgress(word, 0)
    })
  })
  updateActiveWords(seconds)
}

onMounted(() => resetWordsForCurrentLine(clock.value))
watch(box, (pane, _, cleanup) => {
  if (!pane || typeof ResizeObserver === 'undefined') return
  const observer = new ResizeObserver(() => {
    if (!browsing.value && !scrubbing.value) followCurrent()
    updateEdges()
  })
  observer.observe(pane)
  cleanup(() => observer.disconnect())
}, { flush: 'post' })

watch([rows, currentIndex, language], () => {
  resetWordsForCurrentLine(clock.value)
}, { flush: 'post' })

watch(() => clock.value, (seconds) => updateActiveWords(seconds), { flush: 'post' })

watch(rows, () => { browsing.value = false; userScrolling = false })
watch([currentIndex, rows, fontSize, language, scrubbing], ([index, lines, size, lang, dragging], old) => {
  stopFollowing()
  updateEdges()
  if (browsing.value || dragging) return
  const [previous, previousLines, previousSize, previousLang, wasDragging] = old
  if (previous >= 0 && index === previous + 1 && lines === previousLines && size === previousSize &&
      lang === previousLang && !wasDragging && !userScrolling) advanceLine(index)
  else followCurrent()
}, { flush:'post' })
onMounted(followCurrent)
</script>

<template>
  <button v-if="phone && defaultSize!==20 && (rows.length || plainText)" class="lyric-config" @click="settings=true">Aa · 歌词设置</button>
  <MobileSheet v-if="phone && settings" title="歌词设置" done @close="settings=false">
    <div class="lyric-sample" :style="[lyricStyle,{fontSize:fontSize+'px'}]">{{ sample }}</div>
    <div class="adjust font-control">
      <button aria-label="缩小歌词" :disabled="fontSize<=12" @click="fontSize-=2">A−</button>
      <input type="range" aria-label="歌词字号" min="12" max="24" step="2" v-model.number="fontSize">
      <button aria-label="放大歌词" :disabled="fontSize>=24" @click="fontSize+=2">A+</button>
      <span>{{fontSize}} px</span>
    </div>
    <div v-if="translated" class="adjust"><span>语言</span>
      <button v-for="option in languages" :key="option" :aria-pressed="language===option" @click="language=option">{{option}}</button>
    </div>

    <div class="swatches">
      <button v-for="item in palettes" :key="item.key" :aria-pressed="ktvPalette===item.key" @click="setPalette?.(item.key)">
        <i :style="{background:'linear-gradient(90deg,'+item.start+','+item.end+')'}"></i>{{item.label}}
      </button>
    </div>
    <div v-if="ktvPalette==='custom'" class="custom-pair">
      <label>起始色 <input type="color" :value="ktvColor || '#c65d47'" @input="setPalette?.('custom',($event.target as HTMLInputElement).value)"></label>
      <label>结束色 <input type="color" :value="ktvEndColor" @input="setPalette?.('custom',undefined,($event.target as HTMLInputElement).value)"></label>
    </div>
    <details v-if="rows.length" class="sync-adjust">
      <summary>歌词同步 · {{delay.toFixed(1)}} 秒</summary>
      <div v-if="rows.length" class="adjust"><span>同步</span>
      <button :disabled="delay<=-10" @click="delay-=0.5">提前 0.5s</button>
      <button aria-label="重置歌词偏移" @click="delay=0">{{delay.toFixed(1)}}s ↺</button>
      <button :disabled="delay>=10" @click="delay+=0.5">延后 0.5s</button>
    </div>
    </details>
    <button class="restore" @click="resetLyrics">恢复歌词默认设置</button>
  </MobileSheet>
  <div v-if="rows.length || plainText" class="lyric-tools" role="group" aria-label="歌词字号">
    <div v-if="translated" class="language" role="group" aria-label="歌词语言">
      <button v-for="option in languages" :key="option" :aria-pressed="language === option" @click="language = option">{{ option }}</button>
    </div>
    <div v-if="rows.length" class="sync" @keydown.esc.stop.prevent="syncOpen = false"
      @focusout="!($event.currentTarget as HTMLElement).contains($event.relatedTarget as Node) && (syncOpen = false)">
      <button type="button" :aria-expanded="syncOpen" aria-label="歌词同步" @click="syncOpen = !syncOpen">同步{{ delay ? (delay > 0 ? ' +' : ' ') + delay + 's' : '' }}</button>
      <div v-if="syncOpen" class="sync-box">
        <button :disabled="delay <= -10" @click="delay -= 0.5">提前 0.5s</button>
        <button title="重置歌词偏移" @click="delay = 0">{{ delay > 0 ? '+' : '' }}{{ delay.toFixed(1) }}s · 重置</button>
        <button :disabled="delay >= 10" @click="delay += 0.5">延后 0.5s</button>
      </div>
    </div>
    <button type="button" aria-label="缩小歌词" :disabled="fontSize <= 12" @click="fontSize -= 2">A−</button>
    <button type="button" aria-label="恢复默认歌词字号" title="恢复默认字号" @click="fontSize = defaultSize">{{ fontSize }} px</button>
    <button type="button" aria-label="放大歌词" :disabled="fontSize >= 24" @click="fontSize += 2">A+</button>
  </div>
  <div
    ref="box"
    class="lyric-panel"
    :style="[lyricStyle, { '--lyric-size': fontSize + 'px' }]"
    :class="{ browsing, focused: focusLyrics, 'fade-top': !firstVisible, 'fade-bottom': !lastVisible }"
    aria-label="同步歌词"
    @wheel.passive="noteUserScroll"
    @touchmove.passive="noteUserScroll"
    @pointerdown="noteUserScroll"
    @keydown="noteUserScroll"
    @scroll.passive="onScroll"
  >
    <template v-if="rows.length">
      <div v-for="(line, index) in rows" :key="`${line.time}-${index}`" class="lyric-entry">
      <button
        type="button"
        class="lyric-line"
        :class="{ nearby: Math.abs(index-currentIndex)===1, middle: Math.abs(index-currentIndex)===2, far: currentIndex>=0 && Math.abs(index-currentIndex)>2, 'empty-line': !line.text.trim() && !line.translation.trim(), active: index === currentIndex, sung: currentIndex >= 0 && index < currentIndex, distant: index < currentIndex - 1, 'word-timed': Boolean(line.words?.length && !(language === '译文' && line.translation)) }"
        :data-lyric-index="index"
        :data-time="timestamp(Math.max(0, line.time + delay * 1000))"
        :aria-current="index === currentIndex ? 'true' : undefined"
        @click="seekLine(index)"
      >
        <span class="lyric-main" :data-time="timestamp(Math.max(0, line.time + delay * 1000))" :style="lineStyle(index)">
          <span v-if="!line.text.trim() && !line.translation.trim() && index === currentIndex && rows[index+1] && rows[index+1].time - line.time > 4500" class="interlude" aria-label="间奏">• • •</span>
          <template v-else-if="language === '译文' && line.translation">{{ line.translation }}</template>
          <template v-else-if="line.words?.length">
            <span
              v-for="(word, wordIndex) in line.words"
              :key="`${word.time}-${wordIndex}`"
              class="lyric-word"
              :data-word-time="word.time"
              :data-word-duration="word.duration"
            >{{ word.text }}</span>
          </template>
          <template v-else>{{ line.text }}</template>
          <span v-if="!twoLine && line.translation && language === '双语'" class="lyric-inline-translation">（{{ line.translation }}）</span>
        </span>
        <span v-if="twoLine && line.translation && language === '双语'" class="lyric-translation">{{ line.translation }}</span>
      </button>
      </div>
    </template>
    <pre v-else-if="plainText" class="plain-lyrics">{{ plainText }}</pre>
    <p v-else class="empty-lyrics"><i v-if="lyricState.startsWith('纯音乐')" class="instrumental" aria-hidden="true"></i>{{lyricState || '暂无歌词'}}</p>
  </div>
  <div v-if="phone && browsing && currentIndex >= 0" class="browse-actions">
    <button v-if="previewTime && previewRow>=0" class="browse-time" @click="seekLine(previewRow)">▶ {{previewTime}}</button>
    <button ref="returnButton" class="return-to-line" :class="{'in-view':returnVisible}" @click="followCurrent">回到当前句</button>
  </div>
  <button v-else-if="browsing && currentIndex >= 0" ref="returnButton" class="return-to-line" :class="{ 'in-view': returnVisible }" type="button" @click="followCurrent">回到当前句</button>
</template>

<style scoped>
.lyric-panel { position: relative; max-height: 264px; overflow-y: auto; padding: 12px; border: 1px solid var(--border-2, rgb(29 35 48 / 8%)); border-radius: 10px; background: var(--card-solid, #fff); text-align: center; scroll-behavior: smooth; }
.lyric-line { display: block; width: 100%; padding: 6px 8px; border: 0; border-radius: 8px; background: transparent; color: inherit; cursor: pointer; opacity: .55; transition: opacity .26s ease, transform .32s var(--glide), color .18s; }
.lyric-line:hover { opacity: .85; }
.lyric-line.sung { opacity: .8; }
.lyric-line.active { opacity: 1; transform: scale(1.02); }
.lyric-panel.browsing .lyric-line { transform:none; }
.lyric-panel.browsing .lyric-line:not(:hover,:focus-visible) { opacity:.82; }
.lyric-main { display: inline-block; line-height: 1.75; font-weight: 500; color: var(--text-2, #67707f); }
.lyric-main {
  background-image: linear-gradient(90deg, var(--ktv-fill), var(--ktv-glint));
  background-size: var(--line-progress) 100%;
  background-repeat: no-repeat;
  background-color: var(--text-2);
  background-clip: text;
  color: transparent;
  -webkit-text-fill-color: transparent;
}
.lyric-line.active .lyric-main { font-weight: 700; }
.lyric-word { color: var(--text-2); -webkit-text-fill-color: currentColor; }
.lyric-word.word-sung { color: transparent; -webkit-text-fill-color: transparent; }
.lyric-word.word-active {
  background: linear-gradient(90deg, transparent var(--word-progress), var(--text-2) var(--word-progress));
  background-clip: text;
  color: transparent;
  -webkit-text-fill-color: transparent;
}
.lyric-translation { display: block; margin-top: 2px; color: var(--text-3, #98a1b0); font-size: 12px; }
.lyric-line.active .lyric-translation { color: var(--ktv-fill); }
.lyric-inline-translation { color: var(--text-3, #98a1b0); -webkit-text-fill-color: currentColor; font-weight: 400; }
.plain-lyrics { margin: 0; white-space: pre-wrap; font: inherit; text-align: center; }
.empty-lyrics { margin: 0; color: var(--text-3, #98a1b0); }
.return-to-line { align-self: center; flex: none; z-index: 1; margin: -42px auto 4px; min-height: 38px; padding: 0 15px; border: 1px solid var(--border); border-radius: 20px; background: var(--surface-raised); color: var(--text-strong); cursor: pointer; box-shadow: var(--shadow-card); }
.lyric-tools { display: none; }
@media (min-width: 801px) {
  .lyric-tools { display: flex; justify-content: flex-end; align-items: center; gap: 2px; margin-bottom: 4px; }
  .lyric-tools button {
    height: 30px; min-width: 34px; padding-inline: 7px; border: 0; border-radius: 6px;
    color: var(--text-2); background: transparent; font-size: 13px; font-weight: 600; cursor: pointer;
  }
  .lyric-tools button:nth-child(2) { font-size: 12px; font-variant-numeric: tabular-nums; }
  .lyric-tools button:hover:enabled { background: var(--primary-a10); color: var(--primary); }
  .lyric-tools button:disabled { opacity: .4; cursor: default; }
  .lyric-panel { mask-image: linear-gradient(transparent, black var(--top-fade, 0px), black calc(100% - var(--bottom-fade, 0px)), transparent); }
  .fade-top { --top-fade: min(16%,64px); }
  .fade-bottom { --bottom-fade: min(16%,64px); }
  .lyric-line, .plain-lyrics { font-size: var(--lyric-size); overflow-wrap: anywhere; }
  .plain-lyrics { max-height: none; overflow: visible; }
  .lyric-line { position: relative; padding-inline: 42px; opacity: .8; }
  .lyric-line.active { transform: none; }
  .lyric-line.empty-line { min-height: 0; height: 12px; padding: 0; }
  .lyric-line:is(:hover, :focus-visible) { opacity: 1; }
  .lyric-translation { font-size: .83em; }
  .return-to-line { margin: 5px auto 0; min-height: 30px; font-size: 12px; }
}
@media (max-width: 800px) {
  .lyric-line.empty-line { height: 10px; min-height: 0; padding: 0; overflow: hidden; }
  .lyric-line { min-height: 42px; opacity: .75; }
  .return-to-line { position: sticky; bottom: calc(12px + env(safe-area-inset-bottom)); min-height: 44px; margin: 8px auto 0; }
  .lyric-line.sung, .lyric-line.active { opacity: .8; }
  .lyric-line.active { transform: none; }
  .lyric-line.active .lyric-main { font-weight: 500; text-shadow: none; }
  .lyric-line.active .lyric-translation { color: var(--text-3); }
}
.language { margin-right:auto; }
.language button[aria-pressed=true] { color:var(--primary); background:var(--primary-a15); }
@media(min-width:801px) {
  .lyric-panel:not(:hover,:focus-within) { scrollbar-color:transparent transparent; }
  .lyric-panel:not(:hover,:focus-within)::-webkit-scrollbar-thumb { background:transparent; }
  .lyric-line { padding-inline:52px; }
  .lyric-line.sung:not(:hover,:focus-visible) { opacity:.64; }
  .lyric-line.distant:not(:hover,:focus-visible) { opacity:.44; }
  .lyric-line.active .lyric-main { font-weight:600; }
  .lyric-main { position:relative; }
  .lyric-line:is(:hover,:focus-visible):not(.empty-line) .lyric-main::before {
    content:attr(data-time); position:absolute; right:calc(100% + 9px); top:50%; translate:0 -50%;
    width:max-content; white-space:nowrap; word-break:normal; overflow-wrap:normal;
    font:11px/1.3 ui-monospace,monospace; font-variant-numeric:tabular-nums; color:var(--primary); -webkit-text-fill-color:var(--primary);
  }
  .lyric-tools { position:relative; z-index:5; }
  .sync { position:relative; }
  .sync-box { position:absolute; top:100%; right:-88px; display:flex; white-space:nowrap; padding:5px;
    background:var(--surface-raised); border:1px solid var(--border); border-radius:12px; box-shadow:var(--shadow-drop); }
  .lyric-tools .sync button { width:auto; padding-inline:7px; font-size:12px; }
  .lyric-tools .sync button[aria-expanded=true] { color:var(--primary); }

  .return-to-line { color:var(--text-2); background:var(--surface-soft); border-color:var(--border-2); box-shadow:none; font-size:12px; }
}
.lyric-main { overflow-wrap:anywhere; max-width:100%; text-wrap:balance; }
.lyric-line.sung:not(:hover) { opacity:.68; }
.focused .lyric-line.sung .lyric-main { background-image:none; }
.lyric-line.empty-line:has(.interlude) { height:auto; line-height:1.4; }
.interlude { letter-spacing:.35em; color:var(--primary); -webkit-text-fill-color:currentColor; }
@media(min-width:801px) {
  .lyric-panel:not(.browsing) .lyric-line.middle:not(:hover,:focus-visible) { transform:scale(.986); }
  .lyric-panel:not(.browsing) .lyric-line.far:not(:hover,:focus-visible) { transform:scale(.972); }
  .lyric-panel:not(:hover,:focus-within) .lyric-line.nearby { opacity:.76; }
  .lyric-panel:not(:hover,:focus-within) .lyric-line.middle { opacity:.54; }
  .lyric-panel:not(:hover,:focus-within) .lyric-line.far { opacity:.36; }
  .lyric-translation { text-wrap:balance; }
  .lyric-tools:not(:hover,:focus-within):not(:has(.sync-box)) { opacity:.75; }
}

.lyric-config { display:block; margin:4px 4px 0 auto; padding:9px; border:0; background:none; color:var(--text-2); font-size:13px }
.lyric-sample { background:linear-gradient(90deg,var(--ktv-fill),var(--ktv-glint)); background-clip:text; color:transparent; text-align:center; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; line-height:44px; font-weight:700 }
.adjust,.swatches { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:6px; align-items:center }
.adjust { grid-template-columns:40px repeat(3,minmax(0,1fr)) }
.adjust button,.swatches button { min-height:44px; border:none; border-radius:10px; background:var(--surface-muted); color:inherit; font-size:14px }
.adjust button { padding:0 2px; font-size:13px }
.swatches button { padding:9px; font-size:12px }
.swatches i { display:block; height:9px; border-radius:8px; margin-bottom:5px }
:is(.adjust,.swatches) [aria-pressed=true] { box-shadow:inset 0 0 0 1px var(--primary); color:var(--primary) }
@media(max-width:800px),(pointer:coarse) and (max-height:560px) {
  .lyric-tools {display:none}
  .lyric-panel .lyric-line,.lyric-panel .plain-lyrics { font-size:var(--lyric-size) !important }
}
.lyric-sample { line-height:1.5; padding:16px 0; white-space:normal; max-height:4.6em; overflow-wrap:anywhere }
.adjust.font-control { grid-template-columns:42px minmax(0,1fr) 42px 44px; font-size:13px }
.font-control input { width:100%; accent-color:var(--primary); height:40px }
.swatches { display:flex; overflow:auto; padding:3px; scroll-snap-type:x proximity }
.swatches button { min-width:86px; scroll-snap-align:start }
.swatches i { height:22px }
.custom-pair,.custom-pair label { display:flex; gap:8px; align-items:center; justify-content:space-around; font-size:14px }
.custom-pair input { width:42px; height:38px; border:0; background:none }
.sync-adjust summary { padding:12px 3px; color:var(--text-2); font-size:14px }
.restore { font-size:13px }
.browse-time { white-space:nowrap; font-variant-numeric:tabular-nums }
@media(max-width:800px) {
  .lyric-line .lyric-main,.lyric-line .lyric-translation { line-break:strict; text-wrap:balance; line-height:1.6 }
  .lyric-line .lyric-translation { margin-top:5px; font-size:.8em; font-weight:400 }
  .return-to-line { white-space:nowrap }
}
.instrumental { display:block; margin:0 auto 18px; width:62px; height:62px; border-radius:50%; background:radial-gradient(circle,var(--surface) 4%,var(--primary) 5% 22%,transparent 23%),repeating-radial-gradient(circle,#17181b 0 2px,#45474c 3px) }
.browse-time { color:var(--primary) }
.browse-actions { z-index:3; display:flex; justify-content:center; gap:8px; margin:-46px auto 2px; flex:none }
.browse-actions button { position:static; margin:0; height:44px; border-radius:24px; font-size:13px; background:var(--surface-raised); border:1px solid var(--border); padding:0 14px }
.browse-actions .browse-time { color:var(--primary); font-variant-numeric:tabular-nums }
@media(max-width:800px){ .lyric-panel.fade-top { --top-fade:min(12%,48px) } .lyric-panel.fade-bottom { --bottom-fade:min(12%,48px) } }

</style>
