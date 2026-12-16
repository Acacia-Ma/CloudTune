<script setup lang="ts">
import { useDownloadPermission } from '../utils/downloadPermission'
const canDownload = useDownloadPermission()
import { emptyFilters, filterResults, byArtist, categories } from '../utils/resultFilter'
import { formatTime } from '../utils/formatTime'
import { useBack } from '../utils/mobileBack'
import { CaretRightOutlined, ExclamationCircleOutlined } from '@ant-design/icons-vue'
import { usePhone } from '../utils/usePhone'
import MobileSheet from './MobileSheet.vue'
import TrackMenu from './TrackMenu.vue'
import type { QueueEdit } from '../utils/playQueue'
import QueueActions from './QueueActions.vue'
import DownloadNotice, { type DownloadState } from './DownloadNotice.vue'
import { computed, ref, watch } from 'vue'
import { Avatar, Button, Card, Empty, List } from 'ant-design-vue'
import { MAX_COLLECTION_TRACKS, MAX_COLLECTION_ZIP_BYTES } from '../utils/downloads'
import { PlayCircleOutlined, PauseCircleOutlined, DownloadOutlined } from '@ant-design/icons-vue'
import type { Track } from '../types/music'

const popup = ref<InstanceType<typeof TrackMenu>>()
const props = withDefaults(defineProps<{
  title: string
  subtitle?: string
  cover?: string
  description?: string
  previewQuality?: string
  previewId?: Track['id']
  previewState?: 'loading' | 'playing' | 'paused'
  keyword?:string
  previewFailure?: string
  queued?: Track[]
  currentId?: Track['id']
  collection?: boolean
  compactSearch?: boolean
  searchLimit?: number
  tracks: Track[]
  busy?: boolean
  downloadStates?: Record<string, DownloadState>
  downloadingId?: string | number | null
  zipPack?: boolean
  zip?: boolean
  packedTracks?: Track[]
  batchStatus?: string
  retryCount?: number
  canStop?: boolean
  batchDownloading?: boolean
}>(), {
  previewState: 'paused',
  subtitle: '',
  cover: '',
  description: '',
  searchLimit: 0,
  busy: false,
  downloadingId: null,
  batchDownloading: false,
})

const emit = defineEmits<{
  enqueue: [edit: QueueEdit]
  playAll: []
  appendAll: [items: Track[]]
  locate: [id:string]

  playFiltered: [tracks:Track[]]
  preview: [track: Track]
  retryBatch: []
  stopBatch: []
  dismissBatch: []
  select: [track: Track]
  download: [track: Track]
  downloadAll: [tracks: Track[]]
}>()

const phone=usePhone()
const filters=defineModel<ReturnType<typeof emptyFilters>>('filters',{default:emptyFilters})
const localSearch=computed(()=>!!props.compactSearch)
const advanced=ref(false)
const draft=ref(emptyFilters())
const matchCount=computed(()=>filterResults(props.tracks,draft.value).length)
const filtered=computed(()=>filters.value.kind!=='全部'||filters.value.artist||filters.value.unique)
const artists=computed(()=>[...new Set(props.tracks.map(byArtist).filter(Boolean))])
const visible=computed(()=>localSearch.value ? filterResults(props.tracks,filters.value) : props.tracks)
function highlight(value:string) {
  const word=props.keyword?.trim() || ''
  const i=word?value.toLowerCase().indexOf(word.toLowerCase()):-1
  return i<0?[value]:[value.slice(0,i),value.slice(i,i+word.length),value.slice(i+word.length)]
}
const selecting = ref(false)
const selected = ref(new Set<number>())
const continuing = ref(false)
const positions = computed(() => new Map(props.queued?.map((track,index) => [String(track.id),index+1])))
const failedIds = computed(()=>new Set(props.queued?.filter(t=>t.failed).map(t=>String(t.id))))
function retryable(track:Track) {
  return !phone.value && (props.previewFailure===String(track.id) || failedIds.value.has(String(track.id)))
}
let anchor: number | undefined
function choose(event: MouseEvent, index: number) {
  const checked = (event.target as HTMLInputElement).checked
  if (event.shiftKey && anchor !== undefined) {
    for (let i = Math.min(index,anchor); i <= Math.max(index,anchor); i++) {
      if (checked) selected.value.add(i)
      else selected.value.delete(i)
    }
  }
  anchor = index
}
function invert() {
  anchor = undefined
  selected.value = new Set([...visible.value.keys()].filter(i => !selected.value.has(i)))
}
const selectedTracks = computed(() => visible.value.filter((_, index) => selected.value.has(index)))

function closeSelection() {
  anchor = undefined
  continuing.value = false
  selecting.value = false
  selected.value = new Set()
}

function toggleAll() {
  anchor = undefined
  selected.value = selected.value.size === visible.value.length ? new Set() : new Set(visible.value.keys())
}

watch(() => props.tracks, closeSelection)
watch(localSearch,closeSelection)

watch(() => props.packedTracks, packed => {
  if (!selecting.value || !packed?.length) return
  const completed = new Set(packed)
  const remaining = [...selected.value].filter(index => !completed.has(visible.value[index]))
  if (remaining.length === selected.value.size) return
  selected.value = new Set(remaining)
  if (remaining.length) continuing.value = true
  else continuing.value = false
})

const previewId = computed(() => props.tracks.find(t => String(t.id) === String(props.previewId))?.id)
function openTrack(track: Track) {
  emit('select', track)
}

function cleanText(value?: string): string {
  const text = String(value ?? '').trim()
  return text && !/^(undefined|null)$/i.test(text) ? text : ''
}

function trackTitle(track: Track): string {
  return cleanText(track.name) || '未知歌曲'
}

function artistNames(track: Track): string {
  return cleanText(track.artists) || cleanText(track.artist_string) || '未知歌手'
}

function albumName(track: Track): string {
  return cleanText(track.album)
}


function endSelection() {
  closeSelection()
  emit('dismissBatch')
}
useBack(()=>selecting.value && !props.batchDownloading,endSelection,15)
function chooseRow(event:MouseEvent,index:number) {
  if (!phone.value || !selecting.value || (event.target as Element).closest('input')) return
  event.stopPropagation()
  event.preventDefault()
  if(props.batchDownloading) return
  if(selected.value.has(index)) selected.value.delete(index)
  else selected.value.add(index)
}
</script>

<template>
  <TrackMenu ref="popup" :preview="!!previewQuality" :current="previewId" :playing="previewState === 'playing'" :pack="zipPack"
    @play="emit('preview',$event)" @detail="openTrack" @download="emit('download',$event)"
    @next="emit('enqueue',{action:'next',track:$event})" @append="emit('enqueue',{action:'append',track:$event})"/>
  <Card class="track-list-card" :class="{ 'is-selecting': selecting, 'search-track-list': !!previewQuality }" :bordered="false">
    <div class="collection-heading">
      <img v-if="cover" :src="cover" :alt="`${title} 封面`" referrerpolicy="no-referrer" />
      <Avatar v-else-if="!compactSearch" shape="square" size="large">♫</Avatar>
      <div class="collection-copy">
        <div v-if="!compactSearch" class="eyebrow">曲目列表</div>
        <h2>{{ title }}</h2>
        <p v-if="subtitle">{{ subtitle }}</p>
        <span v-if="filtered && localSearch && !phone" class="track-count">{{ visible.length }} / {{ tracks.length }} 首</span><span v-else class="track-count">{{ compactSearch ? `共 ${tracks.length} 首` : searchLimit ? `已返回 ${tracks.length} 首 · 最多请求 ${searchLimit} 首` : `${tracks.length} 首歌曲` }}</span>
      </div>
      <Button v-if="(collection || phone && !compactSearch) && tracks.length && !selecting" type="primary" class="all-songs" @click="emit('playAll')"><CaretRightOutlined/> 播放全部</Button>
      <Button v-if="collection && !phone && tracks.length && !selecting" @click="emit('appendAll',visible)">加入队列</Button>
      <Button
        v-if="canDownload && visible.length && !selecting"
        class="batch-download-button"
        :loading="batchDownloading"
        :disabled="batchDownloading"
        @click="selecting = true"
      >
        批量下载
      </Button>
    </div>
    <div v-if="selecting" class="selection-bar">
      <span v-if="zip && selected.size > MAX_COLLECTION_TRACKS" class="batch-limit" role="status">已选 {{ selected.size }} 首，本包最多 {{ MAX_COLLECTION_TRACKS }} 首</span>
      <div v-if="batchStatus" class="batch-status" role="status"><span>{{ batchStatus }}</span>
        <Button v-if="retryCount && !batchDownloading" @click="emit('retryBatch')">重试失败的 {{ retryCount }} 首</Button>
      </div>
      <label><input type="checkbox" :checked="selected.size === visible.length" :indeterminate="selected.size > 0 && selected.size < visible.length" :disabled="batchDownloading" @change="toggleAll"> 全选<span v-if="phone"> · 已选 {{ selected.size }}</span><span v-else> · 已选 {{ selected.size }} / {{ visible.length }} 首</span></label>
      <template v-if="!phone && !batchDownloading">
        <Button size="small" @click="invert">反选</Button>
        <Button size="small" :disabled="!selected.size" @click="emit('appendAll',selectedTracks)">加入队列</Button>
      </template>
      <Button v-if="batchDownloading && batchStatus" size="small" :disabled="!canStop" @click="emit('stopBatch')">{{ canStop ? '完成当前首后停止' : '将在当前首结束后停止' }}</Button>
      <Button v-if="!batchDownloading" size="small" @click="endSelection()">{{ batchStatus ? '完成' : '取消选择' }}</Button>
      <Button v-if="!phone || selected.size || !batchStatus" class="download-selected" type="primary" :loading="batchDownloading" :disabled="!selected.size || batchDownloading" @click="emit('downloadAll', selectedTracks)">{{ batchDownloading ? '下载中' : (continuing ? '继续下载剩余' : '下载所选') + ' ' + (zip ? Math.min(selected.size, MAX_COLLECTION_TRACKS) : selected.size) + ' 首' }}</Button>
    </div>
    <p v-if="selecting && zip" class="mode-hint">每个 ZIP 最多 {{ MAX_COLLECTION_TRACKS }} 首，音频合计上限 {{ MAX_COLLECTION_ZIP_BYTES / 1024 / 1024 }} MB</p>
    <p v-if="description" class="collection-description">{{ description }}</p>

    <div v-if="localSearch && !selecting" class="filters">
      <div class="filter-top">
        <div><button v-for="kind in categories" :key="kind" :aria-pressed="filters.kind===kind" @click="filters={...filters,kind:filters.kind===kind?'全部':kind}">{{kind}}</button></div>
        <template v-if="!phone">
          <select aria-label="筛选歌手"  :value="filters.artist" @change="filters={...filters,artist:($event.target as HTMLSelectElement).value}">
            <option value="">全部歌手</option><option v-for="a in artists" :key="a">{{a}}</option>
          </select>
          <label title="合并同歌手的同名歌曲"><input type="checkbox" :checked="filters.unique" @change="filters={...filters,unique:!filters.unique}"> 去重</label>
          <button v-if="filtered" @click="filters=emptyFilters()">重置筛选</button>
        </template>
        <button v-else class="advanced"  :aria-pressed="!!filters.artist || filters.unique" @click="draft={...filters};advanced=true">筛选⌄</button>
      </div>
      <div v-if="filtered" class="active-filters">
        <small v-if="!phone">仅筛选当前结果，版本根据歌名和专辑名判断</small>
        <button v-if="phone && filters.artist" @click="filters={...filters,artist:''}">{{filters.artist}} ×</button>
        <button v-if="phone && filters.unique" @click="filters={...filters,unique:false}">去重 ×</button>
        <button v-if="visible.length && !phone" class="append-filtered" @click="emit('appendAll',visible)">＋ 加入队列</button>
        <button v-if="visible.length" class="play-filtered"  @click="emit('playFiltered',visible)"><CaretRightOutlined/> 播放筛选结果 · {{visible.length}}</button>
      </div>
      <MobileSheet v-if="advanced" title="筛选搜索结果" @close="advanced=false">
        <div class="filter-options">
          <label>歌手<select aria-label="筛选歌手" v-model="draft.artist">
            <option value="">全部歌手</option><option v-for="a in artists" :key="a">{{a}}</option>
          </select></label>
          <label>合并同歌手的同名歌曲<input type="checkbox" v-model="draft.unique"></label>
          <small>版本根据歌名和专辑名判断，仅筛选当前结果。</small>
          <Button @click="draft=emptyFilters()">重置筛选</Button>
          <Button type="primary" @click="filters=draft;advanced=false">查看 {{matchCount}} 首歌曲</Button>
        </div>
      </MobileSheet>
    </div>
    <div v-if="previewQuality" class="search-column-head" aria-hidden="true"><span>歌曲</span><span class="artist-head">歌手</span><span class="album-head">专辑</span><span>操作</span></div>
    <List v-if="visible.length" :data-source="visible" :loading="busy" class="track-list">
      <template #renderItem="{ item, index }">
        <List.Item :key="String(item.id)" class="track-row" :style="{ '--row-index': index }" @click.capture="chooseRow($event,index)" :data-chosen="phone && selecting && selected.has(index)" @contextmenu="!selecting && popup?.open($event,item)" :class="{ 'is-previewing': previewId === item.id && previewState === 'playing' }">
          <template #actions>
            <input v-if="previewQuality && selecting && !phone" v-model="selected" type="checkbox" class="track-choice" title="按住 Shift 选择连续歌曲" @click="choose($event,index)" :value="index" :aria-label="`选择歌曲：${trackTitle(item)}`" :disabled="batchDownloading">
            <button v-if="previewQuality && !selecting" class="preview-track"
              :aria-busy="previewId === item.id && previewState === 'loading'"
              :title="previewId === item.id && previewState === 'loading' ? '加载中，点击取消' : retryable(item) ? '播放失败，点击重试' : undefined"
              :aria-label="`${previewId === item.id && previewState !== 'paused' ? '停止试听' : retryable(item) ? '重试试听' : '试听'}：${trackTitle(item)}`" @click="emit('preview', item)">
              <span v-if="previewId === item.id && previewState === 'loading'" class="preview-loader" aria-hidden="true"></span>
              <PauseCircleOutlined v-else-if="previewId === item.id && previewState === 'playing'" />
              <ExclamationCircleOutlined v-else-if="retryable(item)" style="color:var(--danger)"/>
              <PlayCircleOutlined v-else />
            </button>
            <button v-if="phone && previewQuality && !selecting" class="row-more" :aria-label="'更多操作 · '+item.name" @click.stop="popup?.open($event,item)">•••</button>
            <QueueActions v-else-if="!selecting" :track="item" :position="positions.get(String(item.id))"
              :current="String(item.id)===String(currentId)" @locate="emit('locate',String(item.id))"  @edit="emit('enqueue', $event)" />
            <Button
              v-if="canDownload && (phone ? !previewQuality && !selecting : !previewQuality || !selecting)"
              type="link"
              :loading="downloadingId === item.id || downloadStates?.['row-' + item.id]?.kind === 'pending'"
              :aria-label="`${zipPack ? '下载 ZIP' : '下载音频'}：${item.name}`"
              @click="emit('download', item)"
            >
              <span v-if="downloadStates?.['row-' + item.id]?.kind === 'started'" role="status">✓ 已开始下载</span>
              <template v-else><DownloadOutlined v-if="previewQuality" class="row-download-icon" /><span class="row-download-label">{{ zipPack ? '下载 ZIP' : '下载音频' }}</span></template>
            </Button>
          </template>
          <List.Item.Meta>
            <template #avatar>
              <input v-if="selecting && (!previewQuality || phone)" v-model="selected" type="checkbox" class="track-choice" title="按住 Shift 选择连续歌曲" @click="choose($event,index)" :value="index" :aria-label="`选择歌曲：${trackTitle(item)}`" :disabled="batchDownloading">
              <span v-if="previewQuality" class="result-number" aria-hidden="true">
                <span v-if="previewId === item.id && previewState === 'playing'" class="result-wave"><i></i><i></i><i></i><i></i></span>
                <template v-else>{{ String(index + 1).padStart(2, '0') }}</template>
              </span>
              <button v-if="!phone || !selecting" class="track-open" :aria-label="`查看歌曲详情：${trackTitle(item)}`" @click="openTrack(item)">
              <Avatar v-if="item.picUrl" shape="square" :src="item.picUrl" :alt="`${item.name} 封面`" />
              <Avatar v-else-if="previewQuality" shape="square">♫</Avatar>
              <Avatar v-else shape="square">{{ String(index + 1).padStart(2, '0') }}</Avatar>
              </button>
            </template>
            <template #title><button :id="`track-title-${item.id}`" :aria-label="phone && selecting ? trackTitle(item) : '查看歌曲详情'" @click="openTrack(item)" :title="trackTitle(item)" class="track-open track-title" :style="{ color: 'var(--text-strong)' }"><template v-if="localSearch"><span v-for="(part,i) in highlight(trackTitle(item))" :key="i" :class="{match:i===1}">{{part}}</span></template><template v-else>{{ trackTitle(item) }}</template></button></template>
            <template #description>
              <span class="track-description" :style="{ color: 'var(--text-2)' }">
                <span class="track-artist" :title="artistNames(item)"><span class="artist-name">{{ artistNames(item) }}</span><span v-if="previewId === item.id && previewState !== 'paused'" class="preview-status" role="status">{{ previewState === 'loading' ? '加载中' : '试听中' }}</span></span><span v-if="albumName(item)" class="track-album" :title="albumName(item)"><span class="album-dot"> · </span>{{ albumName(item) }}</span><small v-if="phone && localSearch && item.durationMs>0" class="duration">{{formatTime(item.durationMs/1000)}}</small>
              </span>
            </template>
          </List.Item.Meta>
          <DownloadNotice :state="downloadStates?.['row-' + item.id]" @retry="emit('download', item)" />
        </List.Item>
      </template>
    </List>
    <Empty v-else-if="localSearch && tracks.length" description="本页没有符合条件的歌曲"><Button @click="filters=emptyFilters()">清除筛选</Button></Empty>
    <Empty v-else description="没有找到歌曲" />
    <p v-if="compactSearch && searchLimit && tracks.length >= searchLimit" class="mode-hint">仅显示前 {{ searchLimit }} 首，可加上歌手名缩小范围。</p>
  </Card>
</template>

<style scoped>
.row-more { width:42px; height:44px; padding:0; border:0; background:none; color:var(--text-2); letter-spacing:2px; border-radius:50%; vertical-align:middle }
.row-more:active { background:var(--primary-a10); color:var(--primary) }
@media(max-width:800px){
  .track-row[data-chosen=true] { background:var(--primary-a10); border-radius:12px }
  .track-row .track-choice { appearance:none; display:grid; place-items:center; width:24px; height:24px; margin:8px; border-radius:50%; border:1px solid var(--text-2); background:transparent }
  .track-choice:checked { background:var(--primary); border-color:transparent }
  .track-choice:checked::before { content:'✓'; color:var(--surface); font-weight:bold }
  .collection-heading:has(.all-songs) { display:grid; grid-template-columns:1fr 1fr; gap:10px; align-items:center; position:relative }
  .collection-heading:has(.all-songs) > :is(img,.ant-avatar) { width:72px; height:72px; position:absolute; inset:0 auto auto 0; border-radius:12px; object-fit:cover }
  .collection-heading:has(.all-songs) .collection-copy { grid-column:1/-1; min-height:78px; padding-left:84px; min-width:0; overflow-wrap:anywhere }
  .collection-heading:has(.all-songs) .eyebrow { display:none }
  .collection-heading:has(.all-songs) .ant-btn { width:100%; height:42px; margin:0 }
}
</style>

<style scoped>
.filters { margin:8px 0; display:grid; gap:4px; color:var(--text-2); font-size:12px }
.filters div { display:flex; align-items:center; overflow:auto; scrollbar-width:none; gap:6px }
.filters button,.filters select { background:var(--surface-muted); color:inherit; border-radius:20px; flex:none; min-height:36px; padding:0 12px; border:none; max-width:45% }
.filters span { margin-left:auto; white-space:nowrap }
.filters button[aria-pressed=true] { color:var(--primary); background:var(--primary-a15) }
.match { color:color-mix(in srgb,var(--primary) 62%,var(--text-strong)) }
.filters .filter-top > div { min-width:0; mask-image:linear-gradient(to right,black 93%,transparent); padding-right:10px }
.filters .advanced { border-left:1px solid var(--border); background:none; color:var(--primary); border-radius:0 }
.filters .active-filters { flex-wrap:wrap }
.active-filters button { overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.filters .play-filtered { color:var(--primary); background:none; margin-left:auto; max-width:100% }
.filter-options { display:grid; gap:12px; padding:8px 0 }
.filter-options label { display:flex; justify-content:space-between; align-items:center; min-height:44px }
.filter-options select { max-width:75%; background:var(--surface-muted); color:inherit; border:1px solid var(--border); padding:10px; border-radius:10px }
.filter-options input { width:20px; height:20px; accent-color:var(--primary) }
.filter-options button { min-height:44px }
@media(min-width:801px) {
  .filters .append-filtered { margin-left:auto; color:var(--primary); border:1px solid var(--border); background:none }
  .filters .play-filtered { margin-left:0; background:var(--primary-a10) }
  .filters .filter-top label { border:1px solid var(--border); border-radius:20px; padding:0 12px; min-height:36px }
  .filters .filter-top label:has(:checked), .filters button[aria-pressed=true] { background:var(--primary-a15); color:var(--primary); box-shadow:inset 0 0 0 1px var(--primary) }
  .filters { margin:12px 0 16px; font-size:14px; gap:8px }
  .filters .filter-top { flex-wrap:wrap; gap:10px; overflow:visible }
  .filters .filter-top > div { mask-image:none; padding:0; flex-wrap:wrap; overflow:visible }
  .filters .filter-top label { display:flex; align-items:center; gap:6px; cursor:pointer }
  .filters input { appearance:none; margin:0; color:inherit; width:auto; height:auto }
  .filters input:checked::before { content:"✓" }
  .filters label:focus-within { outline:2px solid var(--primary) }
  .filters select { max-width:180px; border:1px solid var(--border); background:var(--surface-raised) }
  .filters button:hover { color:var(--primary); background:var(--primary-a10) }
  .filters button,.filters select { cursor:pointer }
  .filters .active-filters { min-height:36px }
}
.filter-options small,.duration { color:var(--text-2) }
.track-row .track-description:has(.duration) { display:flex; align-items:center; white-space:nowrap; gap:0 }
.track-description:has(.duration) :is(.track-artist,.track-album) { overflow:hidden; text-overflow:ellipsis; min-width:0 }
.track-description:has(.duration) .track-artist { flex:none; max-width:65% }
.track-row.is-previewing .track-description:has(.duration) .track-artist { display:flex; align-items:center; max-width:100%; flex:0 1 auto }
.track-description .artist-name { overflow:hidden; text-overflow:ellipsis }
.track-description .preview-status { flex:none }
.track-row.is-previewing .track-description:has(.duration) .track-album { display:none }
.duration { margin-left:auto; flex:none; font-variant-numeric:tabular-nums; padding-left:5px; font-size:11px }
</style>