<script setup lang="ts">
import { useDownloadPermission } from '../utils/downloadPermission'
const canDownload = useDownloadPermission()
import MobileSheet from './MobileSheet.vue'
import { motionEnabled } from '../utils/motion'
import { usePhone } from '../utils/usePhone'
import { computed, ref, useId, watch, nextTick } from 'vue'
import { CloseOutlined, SearchOutlined, LinkOutlined, UnorderedListOutlined } from '@ant-design/icons-vue'
import { Button, Input, message } from 'ant-design-vue'
import QualitySelect from './QualitySelect.vue'

export type WorkMode = 'search' | 'single' | 'playlist' | 'album' | 'artist' | 'toplist' | 'download'

const props = withDefaults(defineProps<{
  recent?:string[]
  compact?:boolean
  smart?: boolean
  mode: WorkMode
  query: string
  quality: string
  busy: boolean
  searching?: boolean
  toplistsLoading?: boolean
  songSelected?: boolean
  changingQuality?: boolean
}>(), {
  toplistsLoading: false,
})
const emit = defineEmits<{
  clearRecent:[]
  removeRecent:[string]
  automatic: []
  'update:mode': [value: WorkMode]
  'update:query': [value: string]
  'update:quality': [value: string]
  submit: [value: { mode: WorkMode; query: string; quality: string }]
}>()
const qualityInputId = useId()

const modes: Array<{ value: WorkMode; label: string }> = [
  { value: 'single', label: '单曲' },
  { value: 'playlist', label: '歌单' },
  { value: 'album', label: '专辑' },
  { value: 'artist', label: '歌手' },
  { value: 'toplist', label: '榜单' },
  { value: 'search', label: '搜索' },
]
if (canDownload) modes.push({ value: 'download', label: '下载' })
const metadata: Record<WorkMode, { title: string; hint: string; placeholder: string; button: string }> = {
  single: { title: '输入歌曲 URL 或 ID', hint: '支持单曲分享链接或直接输入数字ID', placeholder: '在此输入网易云音乐单曲链接或ID', button: '开始解析' },
  playlist: { title: '输入歌单 ID 或链接', hint: '支持歌单分享链接或直接输入数字ID', placeholder: '在此输入网易云音乐歌单链接或ID', button: '开始解析' },
  album: { title: '输入专辑 ID 或链接', hint: '支持专辑分享链接或直接输入数字ID', placeholder: '在此输入网易云音乐专辑链接或ID', button: '开始解析' },
  artist: { title: '输入歌手 ID 或链接', hint: '支持歌手主页链接（artist?id=xxx）或直接输入数字ID，解析热门歌曲', placeholder: '在此输入歌手ID或主页链接', button: '开始解析' },
  toplist: { title: '官方榜单', hint: '点击榜单卡片即可解析对应榜单曲目（无需输入）', placeholder: '', button: '开始解析' },
  search: { title: '输入搜索关键词', hint: '支持歌曲名、歌手名、专辑名关键词搜索', placeholder: '在此输入关键词进行搜索', button: '开始搜索' },
  download: { title: '输入歌曲 URL 或 ID', hint: '支持网易云音乐单曲链接或数字 ID', placeholder: '在此输入网易云音乐单曲链接或ID', button: '开始下载' },
}
const idMode = ref<'single' | 'album' | 'playlist' | 'artist'>('single')
const numeric = computed(() => /^\d+$/.test(props.query.trim()))
const copy = computed(() => props.smart ? {
  title: '搜索或解析音乐', hint: '', placeholder: '输入歌名、歌手、网易云分享链接或 ID',
  button: numeric.value ? '解析 ID' : '搜索 / 解析',
} : metadata[props.mode])
const buttonLabel = computed(() => props.busy ? (props.searching ? '搜索中…' : '解析中…') : copy.value.button)
const searchShortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'
function changeMode(e:Event) {
  const value = (e.target as HTMLSelectElement).value
  if (value === 'auto') emit('automatic')
  else emit('update:mode',value as WorkMode)
}
const sharePattern=/(?:https?:\/\/)?(?:[\w-]+\.)*(?:music\.163\.com|163cn\.tv)\/[^\s，。】）]+/i
const reading=ref(false)
async function pasteClipboard(){
  if(reading.value || props.busy) return
  reading.value=true
  const mode=props.mode
  try {
    const text=(await navigator.clipboard.readText()).trim()
    if(props.query || props.busy || mode!==props.mode) return
    if(!text) return void message.info('剪贴板没有文字')
    const link=text.match(sharePattern)?.[0]
    emit('update:query',link || text)
    focused.value=false
  } catch {
    message.info('无法读取剪贴板，请长按输入框粘贴')
  } finally { reading.value=false }
}
function pasteShare(e:ClipboardEvent) {
  if(!phone.value || (!props.smart && props.mode==='search')) return
  const url=e.clipboardData?.getData('text/plain').match(sharePattern)?.[0]
  if(!url) return
  e.preventDefault()
  emit('update:query',url)
  focused.value=false
}
const suggestions=computed(()=>{
  const needle=props.query.trim().toLowerCase()
  return (props.recent || []).flatMap(term=>{
    const start=term.toLowerCase().indexOf(needle)
    const end=start+needle.length
    return start<0 ? [] : [{term,before:term.slice(0,start),match:term.slice(start,end),after:term.slice(end)}]
  })
})
function hideKeyboard(){
  if(phone.value && document.activeElement instanceof HTMLInputElement) document.activeElement.blur()
}
function submit() {
  hideKeyboard()
  if (props.busy || props.mode === 'toplist') return
  let query = props.query.trim()
  let mode = props.mode
  if (props.smart) {
    const link = query.match(sharePattern)
    if (link) query = link[0]
    mode = numeric.value ? idMode.value : link || /^https?:\/\//i.test(query) ? 'single' : 'search'
  }
  emit('submit', { mode, query, quality: props.quality })
}
const phone=usePhone()
const more=ref(false)
const menu = ref<HTMLElement>()
const pill = ref<HTMLElement>()
let slide: Animation | undefined
function positionPill(animate = false) {
  const marker = pill.value
  const button = menu.value?.querySelector<HTMLElement>('.mode-option.active')
  if (!marker || !button?.offsetWidth) return
  const before = marker.getBoundingClientRect()
  slide?.cancel()
  marker.style.left = button.offsetLeft + 'px'
  marker.style.top = button.offsetTop + 'px'
  marker.style.width = button.offsetWidth + 'px'
  marker.style.height = button.offsetHeight + 'px'
  const after = marker.getBoundingClientRect()
  if (!animate || !motionEnabled() || !before.width || !marker.animate) return
  // Cross-row movement would sweep over unrelated controls on narrow screens.
  const sameRow = Math.abs(after.top - before.top) < 3
  slide = marker.animate(sameRow ? [
    { transform:'translateX(' + (before.left - after.left) + 'px) scaleX(' + before.width / after.width + ')' },
    { transform:'translateX(0) scaleX(1)' },
  ] : [{ opacity:.35, scale:.92 }, { opacity:1, scale:1 }],
  { duration:sameRow ? 285 : 165, easing:'cubic-bezier(.22,.78,.24,1)' })
}
watch(menu, (nav, _, cleanup) => {
  if (!nav || typeof ResizeObserver === 'undefined') return
  const observer = new ResizeObserver(() => positionPill())
  observer.observe(nav)
  nav.querySelectorAll('.mode-option').forEach(el => observer.observe(el))
  positionPill()
  cleanup(() => { observer.disconnect(); slide?.cancel() })
}, { flush:'post' })
watch([() => props.mode, () => props.smart, phone], () => positionPill(true), { flush:'post' })

const form = ref<HTMLFormElement>()
function feedback(ok: boolean) {
  if (!motionEnabled()) return
  const field = form.value?.querySelector('.query-input')
  field?.animate?.(ok ? [
    { boxShadow:'0 0 0 4px var(--primary-a15)' }, { boxShadow:'0 0 0 0 transparent' },
  ] : [{ translate:'0' }, { translate:'-3px' }, { translate:'3px' }, { translate:'0' }],
  { duration:ok ? 340 : 205, easing:'ease-out' })
}
defineExpose({ feedback })
const focused=ref(false)
const choice=ref(-1)
const recentId=useId()
const suggesting=computed(()=>focused.value && !!suggestions.value.length && (props.smart || props.mode==='search'))
watch([suggestions,focused],()=>{choice.value=-1})
function recentKeys(event:KeyboardEvent) {
  if (event.key==='Escape' && !event.isComposing) {
    focused.value=false
    return
  }
  if (event.isComposing || phone.value || !suggesting.value) return
  if (event.key==='Enter' && choice.value>=0) {
    event.preventDefault()
    repeatSearch(suggestions.value[choice.value].term)
    return
  }
  if (!['ArrowUp','ArrowDown'].includes(event.key)) return
  event.preventDefault()
  const count=suggestions.value.length
  choice.value=event.key==='ArrowDown' ? (choice.value+1)%count : (choice.value<=0?count:choice.value)-1
  nextTick(()=>document.getElementById(recentId+'-'+choice.value)?.scrollIntoView?.({block:'nearest'}))
}
const visibleModes=computed(()=>phone.value ? modes.slice(0,3) : modes)
const extraModes=modes.slice(3)
function repeatSearch(query:string) {
  hideKeyboard()
  focused.value=false
  emit('update:query',query)
  emit('submit',{mode:'search',query,quality:props.quality})
}
</script>

<template>
  <section class="workbench" :class="{condensed:compact}" aria-label="音乐解析">
    <div v-if="!compact" class="mode-copy studio-panel">
      <h2 class="mode-title">{{ copy.title }}</h2>
      <p v-if="copy.hint" class="mode-hint">{{ copy.hint }}</p>
      <span class="studio-art" aria-hidden="true"><i></i></span>
    </div>
    <nav ref="menu" v-if="!compact" class="mode-switch mode-menu" aria-label="解析类型">
      <span ref="pill" class="mode-pill" aria-hidden="true"></span>
      <Button type="text" class="mode-option" :class="{ active: smart }" :aria-pressed="Boolean(smart)" @click="emit('automatic')">智能输入</Button>
      <Button v-for="item in visibleModes" :key="item.value" type="text" class="mode-option"
        :class="{ active: !smart && mode === item.value }" :data-mode="item.value" :aria-pressed="!smart && mode === item.value"
        @click="emit('update:mode', item.value)">{{ item.label }}</Button>
      <Button v-if="phone" type="text" class="mode-option" :class="{active:!smart && extraModes.some(m=>m.value===mode)}" @click="more=true">{{ (!smart && extraModes.find(m=>m.value===mode)?.label) || '更多' }}⌄</Button>
      <MobileSheet v-if="more && phone" title="更多模式" @close="more=false">
        <button v-for="item in extraModes" :key="item.value" @click="more=false;emit('update:mode',item.value)">{{item.label}}</button>
      </MobileSheet>
    </nav>
    <label v-if="smart && numeric" class="id-choice">ID 类型
      <select v-model="idMode"><option value="single">单曲</option><option value="playlist">歌单</option><option value="album">专辑</option><option value="artist">歌手</option></select>
    </label>
    <form ref="form" class="query-form" @focusout="!($event.currentTarget as HTMLElement).contains($event.relatedTarget as Node) && (focused=false)" @submit.prevent="focused=false;submit()">
      <Input v-if="mode !== 'toplist'" class="query-field query-input input-field" @focus="focused=true" @click="focused=true" @keydown="recentKeys" :aria-activedescendant="suggesting && choice>=0?recentId+'-'+choice:undefined" @input="focused=true" @paste="pasteShare" :value="query"
        :placeholder="copy.placeholder" :disabled="busy" aria-label="搜索或解析内容"
        @update:value="emit('update:query', $event)">
        <template #prefix>
          <SearchOutlined v-if="mode === 'search'" class="query-icon" />
          <LinkOutlined v-else-if="mode === 'single'" class="query-icon" />
          <UnorderedListOutlined v-else class="query-icon" />
        </template>
        <template #suffix>
          <Transition name="clear-icon">
            <Button v-if="query" type="text" class="clear-query" aria-label="清空输入" title="清空输入" @mousedown.prevent @click="emit('update:query', '')"><CloseOutlined /></Button>
          </Transition>
          <button v-if="!query && phone && !busy" class="paste-share" type="button" :disabled="reading" @mousedown.prevent @click="pasteClipboard">{{reading?'读取中':'粘贴'}}</button>
          <kbd v-else-if="!query && !busy" aria-hidden="true" class="search-shortcut">{{ searchShortcut }}</kbd>
        </template>
      </Input>
      <div class="recent-search" v-if="suggesting" @mousedown.prevent>
        <div>最近搜索<button v-if="!query.trim()" type="button" @click="emit('clearRecent')">清空</button></div>
        <span v-for="({term,before,match,after},index) in suggestions" :id="recentId+'-'+index" :key="term" :class="{chosen:index===choice}">
          <button type="button" @click="repeatSearch(term)">{{before}}<b style="color:var(--primary)">{{match}}</b>{{after}}</button>
          <button type="button" :aria-label="'移除 '+term" @click="emit('removeRecent',term)">×</button>
        </span>
      </div>
      <select v-if="compact" aria-label="解析类型" :value="smart?'auto':mode" @change="changeMode">
        <option value="auto">智能输入</option>
        <option v-for="item in modes" :key="item.value" :value="item.value">{{ item.label }}</option>
      </select>
      <div v-if="mode !== 'toplist' || songSelected" class="quality-field">
        <label :for="qualityInputId">解析音质</label>
        <QualitySelect :input-id="qualityInputId" :value="quality" :disabled="busy" :loading="changingQuality" @update:value="emit('update:quality', $event)" />
      </div>
      <Button v-if="mode !== 'toplist'" class="submit-button" :aria-label="compact ? buttonLabel : undefined" type="primary" html-type="submit" :aria-busy="busy" :disabled="busy || !query.trim()">
        <span v-if="busy" class="submit-spinner" aria-hidden="true"></span>
        <SearchOutlined v-else-if="compact || mode === 'search'" />
        <span>{{ buttonLabel }}</span>
      </Button>
    </form>

    <div v-if="changingQuality" class="toplist-prompt" role="status">正在切换音质…</div>
    <div v-if="mode === 'toplist' && toplistsLoading" class="toplist-prompt" role="status">正在加载官方榜单…</div>
  </section>
</template>

<style scoped>
.mode-menu { position:relative; isolation:isolate }
.mode-pill {
  position:absolute; pointer-events:none; border-radius:20px; transform-origin:left center;
  background:var(--primary-button); box-shadow:inset 0 -2px 0 rgb(0 0 0 / 18%);
}
.mode-menu:has(.mode-pill[style]) .mode-option.ant-btn.active { background:transparent; box-shadow:none }
.clear-icon-enter-active,.clear-icon-leave-active { transition:scale .16s var(--glide),opacity .14s }
.clear-icon-leave-active { position:absolute; pointer-events:none }
.clear-icon-enter-from,.clear-icon-leave-to { scale:.7; opacity:0 }
.query-form .query-input:focus-within { border-color:var(--primary); box-shadow:0 0 0 3px var(--primary-a10),0 3px 15px var(--primary-a06) }
.query-input:focus-within .query-icon { color:var(--primary) }

@media(min-width:801px) {
  .query-form { position:relative }
  .recent-search { position:absolute; z-index:25; grid-column:2; top:calc(100% + 6px); inset-inline:0; display:grid; padding:10px; max-height:min(340px,45vh); overflow:auto; overscroll-behavior:contain; border:1px solid var(--border); border-radius:14px; background:var(--surface-raised); box-shadow:var(--shadow-float) }
  .recent-search :is(div,span) { display:flex; align-items:center; justify-content:space-between; color:var(--text-2); padding-left:12px; font-size:13px; min-width:0 }
  .recent-search button { background:none; color:inherit; border:0; min-height:36px; padding:0 10px; cursor:pointer }
  .recent-search span button:first-child { flex:1; min-width:0; text-align:left; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; padding-left:0; color:var(--text-strong); font-size:14px }
  .recent-search span:hover,.recent-search .chosen { background:var(--primary-a10); border-radius:9px }
  .recent-search button:hover { color:var(--primary) }
}
.paste-share { background:none; border:0; padding:0 4px; min-width:40px; min-height:36px; color:var(--primary); font-size:13px; font-weight:600 }
</style>
