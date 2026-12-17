<script setup lang="ts">
import { CaretRightOutlined, PauseOutlined, LoadingOutlined } from '@ant-design/icons-vue'
import { paletteKey } from './utils/playerContext'
import { setupMobileBack, useBack } from './utils/mobileBack'
import { applyMotion, revealTheme, motionEnabled } from './utils/motion'
import { usePlayerTransition } from './utils/playerTransition'
import './motion.css'
import { applyAppearance, palette, isLightPalette, oppositePalette } from './utils/appearance'
import { createPlayerVolume, playerVolumeKey } from './utils/playerVolume'
import { reactive, provide, computed, h, nextTick, onMounted, onUnmounted, ref, shallowReactive, shallowRef, watch } from 'vue'
import { Alert, Button, Card, Empty, message } from 'ant-design-vue'
import { CustomerServiceOutlined } from '@ant-design/icons-vue'
import SiteFooter from './components/SiteFooter.vue'
import VinylDisc from './components/VinylDisc.vue'
import SearchWorkbench, { type WorkMode } from './components/SearchWorkbench.vue'
import SongLoading from './components/SongLoading.vue'
import ResultSkeleton from './components/ResultSkeleton.vue'
import { playbackOwner } from './utils/playbackOwner'
import { trackMenuKey, type Continuation, type RadioControls } from './utils/playerContext'
import SongResult, { type SongQualityRequest } from './components/SongResult.vue'
import DownloadNotice, { type DownloadState } from './components/DownloadNotice.vue'
import TrackList from './components/TrackList.vue'
import FloatingToolbar from './components/FloatingToolbar.vue'
import SettingsView from './components/SettingsView.vue'
import StatsView from './components/StatsView.vue'
import CookieConsentDialog from './components/CookieConsentDialog.vue'
import HelpTour from './components/HelpTour.vue'
import {
  type ReportDownload,
  downloadSongWithFilename,
  getArtist,
  getArtistRadio,
  getServerStats,
  getSongSource,
  getToplists,
  parseCollection,
  parseSong,
  searchMusic,
} from './api/music'
import { fillSavedDurations, readPlayback, savePlayback } from './utils/playbackStorage'
import { createNextSource } from './utils/nextSource'
import { asTrack, editTracks, smartTracks, titleKey, nextPlayable, type QueueEdit } from './utils/playQueue'
import type { Chart, LocalStats, Preferences, ResultCollection, ServerStats, SongDetails, Track } from './types/music'
import { MAX_COLLECTION_TRACKS, createCollectionArchive, createSingleSongArchive, formatTrackFilename, safeFilename } from './utils/downloads'
import { addHistoryEntry, clearHistory, loadHistory, saveHistory, type TrackHistoryEntry } from './utils/history'
import { loadPreferences, savePreferences } from './utils/preferences'
import { describeFailure } from './utils/connectionError'
import { buildLyricFile } from './utils/lyricExport'
import { clearLocalStats, loadLocalStats } from './utils/localStats'
import { emptyFilters, filterResults } from './utils/resultFilter'
import { usePhone } from './utils/usePhone'
import { downloadSession, type SingleJob } from './utils/downloadSession'
import { downloadPermission } from './utils/downloadPermission'
import { TemporaryDownloadError } from './utils/downloadRetry'
import { discardParts, type Transfer } from './utils/transferCache'
import { mobileLibrary, metadata, type DownloadRecord } from './utils/mobileLibrary'
import MobileSheet from './components/MobileSheet.vue'
import { formatTime } from './utils/formatTime'
import { getQualityName, isUnsupportedAv3a } from './utils/quality'

const mode = ref<WorkMode>('single')
const query = ref('')
const preferences = ref<Preferences>(loadPreferences())
const quality = ref(preferences.value.quality)
watch(quality, (value) => { if (preferences.value.quality !== value) updatePreferences({ ...preferences.value, quality: value }) })
const props = defineProps<{ account?: { username: string; admin: boolean; canDownload?: boolean; historyKey?: string } | null }>()

const canDownload = !!(props.account?.admin || props.account?.canDownload)
provide(downloadPermission, canDownload)
const accountKey = props.account?.historyKey || props.account?.username
const library=mobileLibrary(accountKey || 'local')
const {heard,tasks}=library
const { singles, batch: activeBatch, storageFailed } = downloadSession(accountKey || 'local')
const showHeard=ref(false)
const previousSongs=computed(()=>heard.value.filter(t=>String(t.id)!==String(active.value?.song.id)))
const playbackKey = accountKey ? 'ct_playback:' + accountKey : ''
provide(playerVolumeKey, createPlayerVolume(accountKey ? 'ct_player_volume:' + accountKey : undefined))
const currentPage = ref<'home' | 'settings' | 'stats'>('home')
const header = ref<HTMLElement | null>(null)
const footer = ref<InstanceType<typeof SiteFooter>>()
const showBacktop = ref(false)
const serverStats = ref<ServerStats | null>(null)
const statsLoading = ref(false)
const statsError = ref('')
const statsLastUpdated = ref<string | null>(null)
const localStats = ref<LocalStats>(loadLocalStats())
let statsTimer: number | null = null
let statsRequest: Promise<void> | null = null
const tourOpen = ref(false)
const tourResetKey = ref(0)
const tourAutoStart = ref(Boolean(localStorage.getItem('ct_cookie_consent')))
const consentOpen = ref(false)
const workbench = ref<InstanceType<typeof SearchWorkbench>>()
const loading = shallowRef<{ mode: WorkMode; track?: Track; origin?: DOMRect; level?: string }>()
const busy = computed(() => !!loading.value)
const showSongLoading = ref(false)
const songLoading = ref<InstanceType<typeof SongLoading>>()
let outgoingBounds: DOMRect | undefined
watch(loading, (request, _, cleanup) => {
  // Measure before the compact search header changes to the detail layout.
  outgoingBounds = songLoading.value?.$el.getBoundingClientRect?.()
  showSongLoading.value = false
  if (!request?.track) return
  const timer = window.setTimeout(() => { showSongLoading.value = true }, 120)
  cleanup(() => clearTimeout(timer))
}, { flush:'sync' })
const errorMessage = ref('')
const successMessage = ref('')
const tracks = ref<Track[]>([])
const historyKey = props.account?.historyKey ? 'ct_history:' + props.account.historyKey : null
const offerImport = ref(false)
const history = ref<TrackHistoryEntry[]>([])
const charts = ref<Chart[]>([])
const toplistsLoading = ref(false)
let requestVersion = 0
// Browsing another detail must not replace the playing session or its queue.
interface Session {
  key: number
  song: SongDetails
  queue: Track[]
  source: string
  autoplay: boolean
  fallback?: boolean
  preferred?: string
  failures?: number
  refreshed?: boolean
  offlineAt?: number
  download?: SongDetails
  stageLoading?: boolean
  stageNotice?: string
  strategy?: Continuation
  results?: Track[]
  radioArtist?: string
  radio?: { reserve: Track[]; more: boolean; loading: boolean; failed?: boolean; seen: Set<string> }
}
let sessionKey = 0
const active = ref<Session | null>(null)
const detail = ref<Session | null>(null)
const song = computed(() => detail.value?.song)
const sessions = computed(() => [...new Set([active.value, detail.value].filter((s): s is Session => !!s))])
const playerRefs = shallowReactive(new Map<number, InstanceType<typeof SongResult>>())
function bindPlayer(key: number, player: unknown) {
  if (player) playerRefs.set(key, player as InstanceType<typeof SongResult>)
  else playerRefs.delete(key)
}
const playing = ref(false)
const pendingSession = ref<number>()
const pendingId = ref<Track['id'] | null>(null)
let playbackRequest = 0
const showResume = computed(()=>isPhone.value && currentPage.value==='home' && showShelf.value && (active.value?.song.resume?.position ?? 0)>0)
const minimized = computed(() => !!active.value && (active.value !== detail.value || currentPage.value !== 'home' || busy.value))
usePlayerTransition(minimized, () => active.value?.key)
function cancelSwitch() {
  playbackRequest++
  pendingId.value = null
}
function activate(session: Session) {
  cancelSwitch()
  if (active.value && active.value !== session) {
    playerRefs.get(active.value.key)?.pause()
    playing.value = false
  }
  active.value = session
}
function markHeard(session: Session) {
  if (session !== active.value) return
  if (owner.privateTab()) { playerRefs.get(session.key)?.pause(); return }
  session.failures = 0
  session.offlineAt = undefined
  const item = session.queue.find(t => String(t.id) === String(session.song.id))
  if (item) item.heard = true
  library.remember({...asTrack(session.song),picUrl:session.song.pic})
}
function onPlayerError(session: Session, error: string) {
  if (session === active.value && minimized.value) message.error(error)
}
function rememberDuration(session: Session, seconds: number) {
  const track = session.queue.find(item => String(item.id) === String(session.song.id))
  if (track && !session.song.is_trial && seconds > 0) track.durationMs = Math.round(seconds * 1000)
}

const owner = playbackOwner(accountKey || 'guest', () => {
  const session = active.value
  if (!session) return
  cancelSwitch()
  const wasPlaying = playing.value
  playerRefs.get(session.key)?.pause()
  if (wasPlaying) message.info(h('span', {class:'stop-recovery'}, [
    '已在其他工作台页面播放',
    h('button',{onClick:() => {
      if (active.value === session && !playing.value) playerRefs.get(session.key)?.toggle()
    }},'继续在此播放'),
  ]), 5)
})
function takePlayback(session:Session) {
  owner.claim()
  activate(session)
  saveSession()
}
onMounted(owner.mount)
onUnmounted(owner.dispose)
function saveSession() {
  const session = active.value
  if (!playbackKey || !session) return
  const state = playerRefs.get(session.key)?.snapshot()
  if (!state) return
  const privateTab = owner.privateTab()
  savePlayback(playbackKey, session, state, privateTab)
  if (!privateTab) {
    try { sessionStorage.removeItem(playbackKey) } catch { /* Session storage unavailable */ }
  }
}
function leavePage() {
  saveSession()
  owner.release()
}
let saveTimer: number
onMounted(() => {
  if (!playbackKey) return
  const draft = readPlayback(playbackKey,true)
  if (draft) owner.keepPrivate()
  const saved = draft ?? readPlayback(playbackKey)
  if (saved) active.value = {
    ...saved, key: ++sessionKey, autoplay: false,
    strategy: saved.strategy ?? (saved.radioArtist ? 'artist' : saved.queue.some(t => t.fixedOrder) ? undefined : 'off'),
    results: saved.results ?? (saved.strategy === 'results' ? saved.queue.filter(t => t.fixedOrder) : undefined),
  }
  if (active.value) {
    const restored = active.value
    const controller = new AbortController()
    const stop = watch(() => active.value?.key, () => controller.abort())
    fillSavedDurations(restored.queue, controller.signal)
      .then(() => { if (active.value === restored) saveSession() })
      .catch(() => { /* Missing metadata must never block playback. */ })
      .finally(stop)
  }
  saveTimer = window.setInterval(() => { if (playing.value) saveSession() }, 10000)
  window.addEventListener('pagehide', leavePage)
})
watch([active, playing, () => active.value?.queue], saveSession, { flush: 'post' })
onUnmounted(() => {
  clearInterval(saveTimer)
  window.removeEventListener('pagehide', leavePage)
})

let closed:Session | undefined
let expiry:number | undefined
function forgetClosed() {
  closed = undefined
  clearTimeout(expiry)
  message.destroy('closed-player')
}
onUnmounted(forgetClosed)
watch(active, session => { if (session && closed) forgetClosed() })
function undoClose() {
  if (!closed || active.value) return
  active.value = closed
  forgetClosed()
}
function closePlayer(offerRestore = true) {
  if (!active.value) return
  cancelSwitch()
  dismissUndo()
  const state = playerRefs.get(active.value.key)?.snapshot()
  if (state && offerRestore) {
    forgetClosed()
    const {position,duration,...modes} = state
    closed = {...active.value, key:++sessionKey, autoplay:false, stageLoading:false,
      song:{...active.value.song,url:'',resume:{position,duration,modes}}}
    expiry = window.setTimeout(forgetClosed,8000)
    message.open({key:'closed-player',type:'info',duration:8,content:h('span',{class:'stop-recovery'},[
      '已关闭播放器 · ' + Math.max(1,closed.queue.length) + ' 首', h('button',{onClick:undoClose},'撤销')
    ])})
  }
  playerRefs.get(active.value.key)?.pause()
  if (playbackKey) {
    try { sessionStorage.removeItem(playbackKey) } catch { /* Session storage unavailable */ }
  }
  if (playbackKey && !owner.privateTab()) {
    owner.release()
    try { localStorage.removeItem(playbackKey) } catch { /* Storage may be disabled. */ }
  }
  active.value = null
  playing.value = false
}
function expandPlayer() {
  if (!active.value) return
  currentPage.value = 'home'
  requestVersion++
  loading.value = undefined
  toplistsLoading.value = false
  clearPendingSourceChange()
  errorMessage.value = successMessage.value = ''
  detail.value = active.value
  if (active.value.song.resume) void loadSongById(active.value.song.id, asTrack(active.value.song))
  if (playbackQueue.value.length) listOriginId.value = String(active.value.song.id)
  else listOriginId.value = null
  void nextTick(() => document.querySelector('.song-result.current-detail')?.scrollIntoView?.({block:'center', behavior:'instant'}))
}

function networkFailure(error: unknown) {
  return error instanceof TypeError || /连接失败|连不上|网络|超时|Failed to fetch/i.test(getErrorMessage(error))
}

function skipFailed(session: Session, track: Track, reason = '音源不可用') {
  const ordered = playerRefs.get(session.key)?.orderedTracks() || session.queue
  const index = ordered.findIndex(item => String(item.id) === String(track.id))
  if (index >= 0) {
    ordered[index].failed = true
    ordered[index].failure = reason
  }
  const loop = playerRefs.get(session.key)?.snapshot()?.loop
  const candidate = nextPlayable(ordered, track.id, loop === 'all' || loop === 'off')
  session.failures = (session.failures || 0) + 1
  if (session.failures >= 3) {
    const retry = (item:Track) => {
      if (active.value !== session || pendingId.value !== null || session.failures !== 3) return
      void switchTrack(item, true, session)
    }
    message.error(h('span', {class:'stop-recovery'}, [
      '连续三首播放失败，已停止自动切歌',
      h('button',{onClick:()=>retry(track)},'重试'),
      candidate && h('button',{onClick:()=>retry(candidate)},'下一首'),
    ]),8)
    return
  }
  if (!preferences.value.autoSkip || !candidate) {
    message.error('《' + track.name + '》播放失败，请重试或更换音质')
    return
  }
  message.info('已跳过《' + track.name + '》')
  void switchTrack(candidate, true, session, true)
}

function resumeSong(session: Session) {
  if (session.song.resume && pendingId.value === null) {
    void switchTrack(asTrack(session.song), true, session, false, session.song.resume.position)
  }
}

function recoverMedia(session: Session, position: number) {
  if (session !== active.value || pendingId.value !== null) return
  if (navigator.onLine === false) {
    session.offlineAt = position
    message.info('网络已断开，已保留播放进度')
    return
  }
  if (!session.refreshed && !session.fallback) {
    session.refreshed = true
    if(touchLayout.value) message.info('正在重新获取播放地址',2)
    void switchTrack(asTrack(session.song), true, session, true, position)
    return
  }
  if (preferences.value.autoFallback && !session.fallback && session.song.level !== 'standard' && !session.download) {
    void switchTrack(asTrack(session.song), true, session, true, position, true)
  } else skipFailed(session, asTrack(session.song), '音频加载或解码失败')
}

function offerResume() {
  const session = active.value
  if (!session || session.offlineAt == null) return
  const position = session.offlineAt
  const song = session.song
  message.info(h('button', { class: 'resume-online', onClick: () => {
    if (active.value === session && session.song === song && !playing.value && pendingId.value == null)
      void switchTrack(asTrack(song), true, session, false, position)
  } }, '网络已恢复 · 继续播放《' + song.name + '》'), 8)
}
onMounted(() => window.addEventListener('online', offerResume))
onUnmounted(() => window.removeEventListener('online', offerResume))

async function switchTrack(track: Track, autoplay: boolean, session?: Session, recovering = false, position?: number, standard = false, playlist?:ResultCollection) {
  if (session && track.failed && String(track.id) === String(session.song.id)) position ??= 0
  const version = ++playbackRequest
  previewFailure.value = undefined
  pendingSession.value = session?.key
  pendingId.value = track.id
  const level = recovering && session && position !== undefined ? session.song.level || session.preferred || quality.value : session?.preferred || quality.value
  const carry = session ? [] : remainingManual()
  if (session && !recovering) session.failures = 0
  const queue = session?.queue ?? []
  try {
    let original = standard ? session?.song : undefined
    let next: SongDetails
    try {
      const requested = standard ? 'standard' : level
      const prepared = session && !standard && position === undefined
        ? upcoming.take(sourceKey(session, track)) : undefined
      const cached = prepared && await prepared
      if (version !== playbackRequest) return
      next = cached?.url ? cached : await parseSong(String(track.id), requested)
      if (autoplay && (!next.url || isUnsupportedAv3a(next.type))) {
        original = next
        throw new Error(next.url ? '格式不支持' : '当前音质没有可播放的音源')
      }
    } catch (error) {
      if (version !== playbackRequest) return
      if (standard || !autoplay || !preferences.value.autoFallback || level === 'standard' || networkFailure(error)) throw error
      next = await parseSong(String(track.id), 'standard')
      standard = true
    }
    if (version !== playbackRequest) return
    if (autoplay && (!next.url || isUnsupportedAv3a(next.type))) throw new Error(next.url ? '格式不支持' : '暂无可播放音源')
    const target: Session = session ?? active.value ?? { key: ++sessionKey, queue, song: next, autoplay, source: '' }
    target.fallback = standard
    target.download = standard && original?.url ? original : undefined
    if (standard && !isPhone.value) message.info('本首暂用标准音质播放')
    if (position !== undefined) next = { ...next, playbackRecovery: { position, revision: version } }
    target.offlineAt = undefined
    if (!recovering || position === undefined) target.refreshed = false
    const item = (session?.queue ?? queue).find(t => String(t.id) === String(track.id))
    if (item) {
      item.failed = false
      item.failure = undefined
      item.downgraded = standard
    }
    if (detail.value && detail.value !== target && String(detail.value.song.id) === String(next.id)) {
      detail.value = target
    }
    if (target === detail.value) clearPendingSourceChange()
    if (!session && active.value) playerRefs.get(active.value.key)?.stopShuffle()
    if (autoplay) activate(target)
    if (target === active.value) playing.value = false
    target.stageNotice = standard && isPhone.value ? (canDownload && target.download ? "当前播放标准音质，下载保留"+getQualityName(target.download.level) : "当前播放标准音质") : undefined
    if (playlist && !session && target.queue.length) rememberEdit(target, "已更换播放队列", true)
    target.song = next
    if (!session && active.value) startQueue(active.value, playlist ?? null, carry)
    target.autoplay = autoplay && position === undefined
    if (target === detail.value) recordHistory(next)
  } catch (error) {
    if (version !== playbackRequest) return
    if (!recovering) previewFailure.value = String(track.id)
    if (networkFailure(error)) {
      if (session && position !== undefined && String(track.id) === String(session.song.id)) session.offlineAt = position
      message.error('网络连接失败，请稍后重试')
    }
    else if (session && autoplay) skipFailed(session, track, getErrorMessage(error).includes('格式') ? '格式不支持' : '音源不可用')
    else message.error('切歌失败，请重试或更换音质')
  } finally {
    if (version === playbackRequest) pendingId.value = null
  }
}

function remainingManual() {
  const previous = active.value
  if (!previous) return []
  const order = playerRefs.get(previous.key)?.orderedTracks() ?? previous.queue
  const current = order.findIndex(t => String(t.id) === String(previous.song.id))
  return order.slice(current + 1).filter(t => t.origin === 'next' || t.origin === 'manual')
}

function startQueue(session: Session, list: ResultCollection | null, carry: Track[] = [], strategy?: Continuation) {
  session.strategy = strategy ?? preferences.value.continuation ?? 'artist'
  if (!strategy && !list) { undoStacks.delete(session); dismissUndo() }
  if (!strategy) session.results = list ? undefined : mode.value==='search'
    ? filterResults(tracks.value,resultFilters.value) : [...tracks.value]
  session.preferred = quality.value
  session.radio = undefined
  session.radioArtist = undefined
  if (list) {
    session.strategy = undefined
    session.queue = list.tracks.map(t => ({ ...t, fixedOrder: true }))
    session.source = list.title
    return
  }
  const first = asTrack(session.song)
  const manual = carry.filter(t => String(t.id) !== String(first.id))
  session.queue = [first, ...manual]
  const strategyMode = session.strategy
  if (strategyMode === 'results' || strategyMode === 'off') {
    const results = session.results ?? []
    const index = results.findIndex(t => String(t.id) === String(first.id))
    if (strategyMode === 'results' && index >= 0) {
      const ids = new Set(manual.map(t => String(t.id)))
      session.queue = results.flatMap((t, i) => i === index ? [{ ...first, fixedOrder: true },...manual] : ids.has(String(t.id)) ? [] : [{ ...t, fixedOrder: true }])
      session.source = '搜索结果顺序'
    } else {
      session.strategy = 'off'
      session.source = manual.length ? '手动队列' : '单曲播放'
    }
    return
  }
  session.source = '正在获取歌手热门歌曲…'
  session.radio = { reserve: [], more: true, loading: true, seen: new Set() }
  const radio = session.radio
  void getArtistRadio(first.id).then(artist => {
    if (session.radio !== radio) return
    session.radioArtist = artist?.title
    radio.reserve = smartTracks(first, artist?.tracks ?? [], 101).slice(1)
    radio.loading = false
    appendRadio(session, 29)
    radio.more = !!artist?.title
    session.source = artist ? '智能续播 · ' + artist.title : '暂无更多热门歌曲'
  }).catch(() => {
    if (session.radio === radio) {
      session.source = '智能续播'
      radio.loading = false
      radio.failed = true
    }
  })
}

// Queue overrides belong to this player, not the global default or a fixed album.
function radioControls(session: Session): RadioControls | undefined {
  if (!session.strategy) return
  const radio = session.radio
  const change = (mode: Continuation) => {
    rememberEdit(session, '已切换续播方式', true)
    if (mode === 'off') {
      session.strategy = mode
      session.radio = undefined
      session.radioArtist = undefined
      session.source = '仅当前队列'
      return
    }
    const player = playerRefs.get(session.key)
    const order = player?.orderedTracks() ?? session.queue
    const current = order.findIndex(t => String(t.id) === String(session.song.id))
    const manual = order.slice(current + 1).filter(t => t.origin === 'manual' || t.origin === 'next')
    player?.stopShuffle()
    const preferred = session.preferred
    startQueue(session, null, manual, mode)
    checkPending(session)
    session.preferred = preferred
  }
  return {
    mode: session.strategy, change,
    canUseResults: !!session.results?.some(t => String(t.id) === String(session.song.id)),
    status: radio?.failed ? '补充歌曲失败' : radio?.loading && session.radioArtist ? '正在补充歌曲…'
      : radio && !radio.loading && !radio.more && !radio.reserve.length && session.radioArtist ? '已添加全部可用推荐' : undefined,
    retry: radio?.failed ? () => session.radioArtist ? void extendRadio(session, true) : change('artist') : undefined,
  }
}

function appendRadio(session: Session, count: number) {
  const radio = session.radio!
  const extra: Track[] = []
  const remember = (track: Track) => {
    radio.seen.add('id:' + track.id)
    radio.seen.add(titleKey(track.name))
  }
  session.queue.forEach(remember)
  while (radio.reserve.length && extra.length < count) {
    const track = radio.reserve.shift()!
    if (radio.seen.has('id:' + track.id) || radio.seen.has(titleKey(track.name))) continue
    remember(track)
    extra.push({ ...track, origin: 'smart' })
  }
  if (extra.length) session.queue = [...session.queue, ...extra]
}

async function extendRadio(session: Session, retry = false) {
  const artist = session.radioArtist
  if (!artist || !preferences.value.extendRadio || (!retry && (session !== active.value || !playing.value))) return
  if (!session.radio) session.radio = { reserve: [], more: true, loading: false, seen: new Set() }
  const radio = session.radio
  if (radio.loading) return
  if (radio.reserve.length) appendRadio(session, 15)
  const order = playerRefs.get(session.key)?.orderedTracks() ?? session.queue
  const index = order.findIndex(t => String(t.id) === String(session.song.id))
  if (!retry && (!radio.more || session.queue.length - index > 4)) return
  radio.failed = false
  // The search endpoint has no pagination. Only expand once per radio session.
  radio.more = false
  radio.loading = true
  try {
    const songs = await searchMusic(artist, 100)
    if (session.radio !== radio) return
    radio.reserve = songs.filter(t => t.id && t.name && (t.artists || t.artist_string || '')
      .split(/[,，、/]/).some(name => name.trim() === artist))
    appendRadio(session, 15)
  } catch { radio.failed = true }
  finally { radio.loading = false }
}

const upcoming = createNextSource()
function sourceKey(session: Session, track: Track) {
  return JSON.stringify([session.key, session.song.id, track.id, session.preferred || quality.value])
}
function prepareNext(session: Session, track?: Track) {
  if (session !== active.value) return
  if (!track || !preferences.value.prefetchNext || pendingId.value !== null || !playing.value || navigator.onLine === false) {
    upcoming.clear()
    return
  }
  upcoming.warm(sourceKey(session, track), String(track.id), session.preferred || quality.value)
}
watch(active, () => upcoming.clear())
watch(() => preferences.value.prefetchNext, enabled => { if (!enabled) upcoming.clear() })
onUnmounted(upcoming.clear)

const undo = shallowRef<{ text: string; restore: () => void; target: Element | string } | null>(null)
let undoTimer: ReturnType<typeof setTimeout>
function dismissUndo() {
  clearTimeout(undoTimer)
  undo.value = null
}
onUnmounted(dismissUndo)

const undoStacks = new WeakMap<Session, (() => void)[]>()
function checkPending(session: Session) {
  if (pendingSession.value === session.key && pendingId.value != null &&
      !session.queue.some(t => String(t.id) === String(pendingId.value))) cancelSwitch()
}
function rememberEdit(session: Session, text: string, replacesSource = false) {
  dismissUndo()
  const player = playerRefs.get(session.key)
  const base = [...session.queue]
  const visible = [...(player?.orderedTracks() ?? base)]
  const shuffle = !!player?.snapshot()?.shuffle.length
  const { radio, radioArtist, strategy, source, results, preferred } = session
  const radioState = replacesSource && radio && !radio.loading ? { ...radio, reserve:[...radio.reserve], seen:new Set(radio.seen) } : radio
  const stack = undoStacks.get(session) ?? []
  undoStacks.set(session, stack)
  stack.push(() => {
    // Artist recommendations may have arrived after the edit. Keep them when
    // rolling back a local edit, without reviving removed or duplicate IDs.
    const originalIds = new Set(base.map(t => String(t.id)))
    const additions = replacesSource ? [] : session.queue.filter(t => t.origin === 'smart' && !originalIds.has(String(t.id)))
    const restored = [...base, ...additions]
    if (!restored.some(t => String(t.id) === String(session.song.id))) {
      if (!replacesSource) {
        message.info('当前歌曲已变化，无法恢复之前的队列')
        return
      }
      const now = asTrack(session.song)
      restored.unshift(now)
      visible.unshift(now)
    }
    player?.setOrder([...visible, ...additions], shuffle)
    session.queue = restored
    if (replacesSource) {
      Object.assign(session, { radio:radioState, radioArtist, strategy, source, results, preferred })
      if (radioState?.loading) {
        if (!radioArtist && strategy === 'artist') {
          const preferred = session.preferred
          startQueue(session, null, base.filter(t => t.origin === 'manual' || t.origin === 'next'), strategy)
          session.preferred = preferred
        } else {
          radioState.loading = false
          radioState.failed = true
        }
      }
    }
    checkPending(session)
  })
  if (stack.length > 10) stack.shift()
  undo.value = { text, target: document.querySelector('.listening-stage[open]') || 'body', restore: () => undoEdit(session) }
  undoTimer = setTimeout(dismissUndo, 5000)
}
function undoEdit(session: Session) {
  dismissUndo()
  undoStacks.get(session)?.pop()?.()
}

function manageQueue(session: Session, edit: QueueEdit) {
  const player = playerRefs.get(session.key)
  const queue = player?.orderedTracks() ?? session.queue
  const duplicate = edit.action === 'append' && queue.some(t => String(t.id) === String(edit.track.id))
  const next = duplicate ? queue : editTracks(queue, session.song.id, edit)
  if (next === queue) {
    if (edit.action === 'append' || edit.action === 'next') {
      const id = String(edit.track.id)
      const index = queue.findIndex(t => String(t.id) === id)
      if (index < 0) return
      const item = queue[index]
      const key = 'duplicate-track'
      const valid = () => {
        message.destroy(key)
        return sessions.value.includes(session) && session.queue.some(t => String(t.id) === id)
      }
      message.open({ key, type:'info', duration:6, content:h('span',{class:'stop-recovery'},[
        '《' + item.name + '》已在队列第 ' + (index + 1) + ' 首',
        h('button',{onClick:()=> { if (valid()) player?.reveal(id) }},'定位歌曲'),
        id !== String(session.song.id) && !item.failed && h('button',{onClick:()=>{
          if (valid()) manageQueue(session,{action:'next',track:item})
        }},'下一首播放'),
      ]) })
    }
    return
  }
  const base = session.queue
  const shuffle = player?.snapshot()?.shuffle.length
  rememberEdit(session, edit.action === 'remove' ? '已移除《' + edit.track.name + '》'
    : next.length < queue.length ? '已清理 ' + (queue.length - next.length) + ' 首歌曲'
    : edit.action === 'append' ? '已加入队列' : edit.action === 'next' ? '已设为下一首'
    : edit.action === 'batchNext' ? '已安排 ' + edit.ids.length + ' 首接下来播放' : '已调整顺序', edit.action === 'clear')
  if (edit.action === 'clear') {
    session.radio = undefined
    session.radioArtist = undefined
    session.source = '手动队列'
    if (session.strategy) session.strategy = 'off'
  }
  if (shuffle) {
    const original = edit.action === 'batchNext' || edit.action === 'next' || edit.action === 'append'
      ? editTracks(base, session.song.id, edit) : base
    player?.setOrder(next, true)
    const byId = new Map(next.map(t => [String(t.id), t]))
    session.queue = original.filter(t => byId.has(String(t.id))).map(t => byId.get(String(t.id))!)
  } else session.queue = next
  checkPending(session)
}

let pendingQueue: { version: number; tracks: Track[] } | undefined

async function enqueue(edit: QueueEdit, extra: Track[] = [], notice='已加入队列') {
  if (active.value) return manageQueue(active.value, edit)
  if (edit.action !== 'append' && edit.action !== 'next') return
  if (pendingQueue?.version === playbackRequest) {
    pendingQueue.tracks = editTracks(pendingQueue.tracks, pendingQueue.tracks[0].id, edit)
    if (extra.length) {
      const ids = new Set(pendingQueue.tracks.map(t => String(t.id)))
      pendingQueue.tracks.push(...extra.filter(t => !ids.has(String(t.id))))
    }
    return
  }
  const version = ++playbackRequest
  pendingQueue = { version, tracks: [edit.track, ...extra] }
  pendingId.value = null
  try {
    const first = await parseSong(String(edit.track.id), quality.value)
    if (version !== playbackRequest) return
    if (!first.url) throw new Error()
    active.value = { key: ++sessionKey, song: first, queue: [asTrack(first), ...pendingQueue.tracks.slice(1)], source: '手动队列', preferred: quality.value, autoplay: false }
    const created = active.value
    dismissUndo()
    undo.value = { target:'body', text:notice + '，点击底部播放', restore:()=>{
      dismissUndo()
      if (active.value === created && version === playbackRequest && !playing.value) closePlayer(false)
      else message.info('播放状态已变化，已保留当前队列')
    }}
    undoTimer = setTimeout(dismissUndo,5000)
  } catch {
    if (version === playbackRequest) message.error('暂时无法加入队列，请重试')
  } finally {
    if (pendingQueue?.version === version) pendingQueue = undefined
  }
}

const previewFailure = ref<string>()
const orderedQueue = computed(() => active.value
  ? playerRefs.get(active.value.key)?.orderedTracks() ?? active.value.queue : [])
function locateQueued(id:string) {
  if (active.value) playerRefs.get(active.value.key)?.reveal(id)
}
function appendCollection(items: Track[]) {
  const session = active.value
  const seen = new Set(session?.queue.map(t => String(t.id)))
  const additions = items.filter(t => {
    if (seen.has(String(t.id))) return false
    seen.add(String(t.id))
    return true
  }).map(t => ({ ...t, origin: 'manual' as const }))
  if (!additions.length) return message.info('这些歌曲已在队列中')
  const skipped = items.length - additions.length
  const notice = '已加入 ' + additions.length + ' 首' + (skipped ? '，跳过 ' + skipped + ' 首重复歌曲' : '')
  if (!session) {
    void enqueue({ action:'append', track:additions[0] }, additions.slice(1), notice)
    return
  }
  rememberEdit(session, notice)
  const player = playerRefs.get(session.key)
  const append = (queue: Track[]) => {
    const next = [...queue]
    const current = next.findIndex(t => String(t.id) === String(session.song.id))
    const radio = next.findIndex((t, i) => i > current && t.origin === 'smart')
    next.splice(radio < 0 ? next.length : radio, 0, ...additions)
    return next
  }
  if (player?.snapshot()?.shuffle.length) player.setOrder(append(player.orderedTracks()), true)
  session.queue = append(session.queue)
  checkPending(session)
}

function playList(list:ResultCollection, track=list.tracks[0], all=false) {
  if (!track) return
  const cancel=String(pendingId.value)===String(track.id)
  cancelSwitch()
  if(cancel) return
  const session=active.value
  if(session && String(session.song.id)===String(track.id)) {
    const player=playerRefs.get(session.key)
    if (!all) return player?.toggle()
    rememberEdit(session, '已更换播放队列', true)
    player?.stopShuffle()
    startQueue(session,list)
    if(!playing.value) player?.toggle()
    return
  }
  if (!all && list === shelfList) return preview(track)
  void switchTrack(track,true,undefined,false,undefined,false,list)
}
function preview(track: Track) {
  const cancel = pendingId.value === track.id
  cancelSwitch()
  if (cancel) return
  if (active.value && String(active.value.song.id) === String(track.id)) {
    playerRefs.get(active.value.key)?.toggle()
  } else {
    const existing = active.value?.queue.some(t => String(t.id) === String(track.id))
    void switchTrack(track, true, existing ? active.value! : undefined)
  }
}
onUnmounted(cancelSwitch)
const songQualityRequest = ref<SongQualityRequest | null>(null)
const downloadVersion = ref<SongDetails | null>(null)
const changingQuality = ref(false)
let qualityRequestId = 0
const collection = ref<ResultCollection | null>(null)
const resultTitle = ref('')
function fadeSkeleton(el: Element, done: () => void) {
  if (!motionEnabled() || el.hasAttribute('hidden') || !el.animate) return done()
  el.setAttribute('aria-hidden', 'true')
  const opacity = getComputedStyle(el).opacity
  const node = el as HTMLElement
  node.style.zIndex = '1'
  if (!el.classList.contains('song-loading')) {
    node.style.position = 'absolute'
    node.style.inset = '0 0 auto'
    el.animate([{opacity}, {opacity:0}], {duration:155}).finished.then(done, done)
    return
  }
  // Freeze the outgoing card in viewport coordinates before mobile scrolls.
  const bounds = outgoingBounds ?? el.getBoundingClientRect()
  Object.assign(node.style, {
    position:'fixed', left:bounds.left + 'px', top:bounds.top + 'px', width:bounds.width + 'px',
  })
  // The player mounts after the loading pane starts leaving. Match the actual
  // sleeve and seek bar positions after the mobile scroll adjustment.
  nextTick(() => {
    const player = el.parentElement?.querySelector('.song-result.current-detail')
    const duration = isPhone.value ? 220 : 285
    const easing = 'cubic-bezier(.22,.75,.24,1)'
    const entryShift = player ? parseFloat(getComputedStyle(player).translate.split(' ')[1]) || 0 : 0
    function align(part: string, target: string, square: boolean) {
      const item = el.querySelector(part)
      const end = player?.querySelector(target)?.getBoundingClientRect()
      if (!item || !end?.width) return
      const box = item.getBoundingClientRect()
      if (!box.width || !box.height) return
      const scale = end.width / (square ? box.height : box.width)
      const x = end.left - box.left
      const y = end.top - entryShift - box.top + (square ? 0 : (end.height - box.height)/2)
      const transform = 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ',' + (square ? scale : 1) + ')'
      item.animate([{transformOrigin:'top left', transform:'none'}, {transformOrigin:'top left', transform}], {duration, easing})
    }
    align('.loading-art', '.detail-sleeve', true)
    align('.loading-line', '.seek-track', false)
    el.animate([{opacity}, {opacity:.88, offset:.35}, {opacity:0}], {duration}).finished.then(done, done)
  })
}
const resultLists = ref<HTMLElement>()
// Run entry effects once per result set, not each time v-show reveals it.
let presented: Track[] | undefined
let presentedCount = 0
watch(() => {
  const rows = collection.value?.tracks ?? tracks.value
  return { rows, count:rows.length, shown:!busy.value && !song.value }
}, ({ rows, count, shown }) => {
  if (!count) { presented = undefined; presentedCount = 0; return }
  if (!shown || !resultLists.value) return
  const fresh = rows !== presented
  const start = fresh ? 0 : presentedCount
  presented = rows
  presentedCount = count
  if (!motionEnabled() || start >= count) return
  const frames = [{ opacity:0, translate:'0 8px' }, { opacity:1, translate:'0 0' }]
  const timing = { duration:245, easing:'cubic-bezier(.22,.75,.24,1)' }
  if (fresh) resultLists.value.querySelector('.track-list-card')?.animate?.(frames, timing)
  const entries = resultLists.value.querySelectorAll('.track-row')
  for (let i = start; i < Math.min(start + 7, entries.length); i++) {
    entries[i].animate?.(frames, { ...timing, delay:(i - start) * 26, fill:'backwards' })
  }
}, { flush:'post' })
const resultFilters=ref(emptyFilters())
const submittedKeyword = ref('')
const tabTitle = computed(() => {
  const player = active.value
  if (player) {
    const title = [player.song.name, player.song.ar_name].filter(Boolean).join(' - ')
    return (playing.value ? '▶ ' : 'Ⅱ ') + title
  }
  if (currentPage.value === 'settings') return '偏好设置 · CloudTune'
  if (currentPage.value === 'stats') return '数据统计 · CloudTune'
  if (song.value) return [song.value.name, song.value.ar_name].filter(Boolean).join(' - ') + ' · CloudTune'
  if (collection.value) return collection.value.title + ' · CloudTune'
  if (resultTitle.value === '搜索结果') return submittedKeyword.value + ' - 搜索结果 · CloudTune'
  return resultTitle.value ? resultTitle.value + ' · CloudTune' : '云音 · CloudTune'
})
watch(tabTitle, title => { document.title = title }, { immediate: true })
const touchLayout=usePhone(true)
const phoneLayout = window.matchMedia?.('(max-width: 800px)')
const isPhone = ref(Boolean(phoneLayout?.matches))
function updateLayout(event: MediaQueryListEvent) { isPhone.value = event.matches }
onMounted(() => phoneLayout?.addEventListener('change', updateLayout))
onUnmounted(() => phoneLayout?.removeEventListener('change', updateLayout))
const showShelf = computed(() => (mode.value === 'search' || mode.value === 'single') && !busy.value && !song.value && !resultTitle.value && !errorMessage.value)
const compactDesktop = computed(() => !isPhone.value && (Boolean(song.value) || resultTitle.value === '搜索结果'))
const foldHistory = computed(() => compactDesktop.value || compactHistory.value || (!isPhone.value && showShelf.value))
const compactHistory = computed(() => isPhone.value && mode.value === 'search' && resultTitle.value === '搜索结果')
const historyStrip = ref<HTMLElement | null>(null)
function scrollHistory(direction: number) {
  const strip = historyStrip.value
  if (strip) strip.scrollBy({ left: direction * strip.clientWidth * 0.85 })
}

const historyPanel = ref<HTMLDetailsElement | null>(null)
function closeHistoryPanel() {
  const panel = historyPanel.value
  if (!panel?.open) return
  panel.open = false
  panel.querySelector('summary')?.focus({ preventScroll: true })
}

function closeHistoryOutside(event: Event) {
  const panel = historyPanel.value
  if (panel?.open && !isPhone.value && !panel.contains(event.target as Node)) panel.open = false
}

const historySlot = ref<HTMLElement | null>(null)
const playbackQueue = computed<Track[]>(() => {
  if (collection.value?.tracks?.length) return collection.value.tracks
  return tracks.value
})
const tourResultTarget = computed(() => {
  if (currentPage.value !== 'home') return null
  if (song.value) return '.results-area .song-result.current-detail'
  if (collection.value || tracks.value.length) return '.results-area .track-list-card'
  if (charts.value.length) return '.results-area .charts-card'
  return null
})
const downloads = ref<Record<string, DownloadState>>({})
const downloadTimers = new Map<string, ReturnType<typeof setTimeout>>()
onUnmounted(() => downloadTimers.forEach(clearTimeout))

async function runDownload(key: string, save: (report: ReportDownload) => Promise<string | void> | void) {
  const states = downloads.value
  if (states[key]?.kind === 'pending') return
  clearTimeout(downloadTimers.get(key))
  states[key] = { kind: 'pending' }
  try {
    const fallback = await save(progress => {
      if (states[key]?.kind === 'pending') states[key].progress = progress
    })
    if (states !== downloads.value) return
    if (fallback) states[key] = { kind: 'fallback', title: fallback }
    else {
      states[key] = { kind: 'started' }
      downloadTimers.set(key, setTimeout(() => {
        delete states[key]
        downloadTimers.delete(key)
      }, 2500))
    }
  } catch (error) {
    const message = getErrorMessage(error)
    const failure = describeFailure(message)
    states[key] = { kind: 'error', title: failure.title, detail: failure.detail || message }
  }
}
const mobilePanel = ref<'lyrics' | 'queue'>('lyrics')
let resultScroll:number | undefined
const listOriginId = ref<string | null>(null)
const listLabels: Partial<Record<WorkMode, string>> = {
  search: '返回搜索结果', playlist: '返回歌单', album: '返回专辑',
  artist: '返回歌手曲目', toplist: '返回榜单曲目',
}
const backLabel = computed(() => mode.value === 'search' && !isPhone.value && submittedKeyword.value
  ? `返回“${submittedKeyword.value}”的搜索结果` : listLabels[mode.value] ?? '返回曲目列表')

const packedTracks = shallowRef<Track[]>([])
const tasksOpen = ref(false)
const taskFilter = ref('全部')
const taskGroups = ['全部','下载中','待处理','已结束']
watch(tasksOpen, open => { if (open) taskFilter.value = '全部' })
const filteredTasks = computed(() => inactiveTasks.value.filter(t => {
  if (taskFilter.value === '全部') return true
  if (taskFilter.value === '下载中') return false
  return Boolean(t.failed.length || t.rest.length) === (taskFilter.value === '待处理')
}))
function failedDownload(track:Track,error:unknown) {
  const reason = getErrorMessage(error)
  const failure = networkFailure(error) ? '网络连接失败' : /100 MB|压缩限制|上限/.test(reason) ? '超过打包上限'
    : /权限|VIP|付费/.test(reason) ? '音源权限受限' : /格式/.test(reason) ? '格式不支持' : '暂时无法获取音频'
  return {...track, failure}
}
const taskId=ref(0)
const taskRest=shallowRef<Track[]>([])
const inactiveTasks=computed(()=>tasks.value.filter(t=>!batchDownloading.value || t.id!==taskId.value))
const incomplete=computed(()=>inactiveTasks.value.filter(t=>t.failed.length||t.rest.length).length)
const runningCount = computed(() => Number(batchDownloading.value) + runningSingles.value.length)
const pendingCount = computed(() => incomplete.value + failedSingles.value.length)
const taskCount = computed(() => runningCount.value + pendingCount.value)
const allCount = computed(() => inactiveTasks.value.length + Number(batchDownloading.value) + singles.value.length)
const endedCount = computed(() => allCount.value - taskCount.value)
const toolbarProgress = computed(() => batchDownloading.value
  ? taskDone.value / Math.max(1, taskTotal.value)
  : runningSingles.value.length ? (runningSingles.value[0].state.progress?.percent ?? 0) / 100 : undefined)
function clearFinished() {
  tasks.value = tasks.value.filter(t => (batchDownloading.value && t.id === taskId.value) || t.failed.length || t.rest.length)
  for (const job of singles.value) if (['started','fallback'].includes(job.state.kind)) removeSingle(job.key)
}
const taskDate=new Intl.DateTimeFormat('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'})
function taskSummary(t:DownloadRecord){
  if(!t.total) return t.status
  const done=t.total-t.failed.length-t.rest.length
  return [t.prefs.batchZip?'已打包 '+done+' 首':'已发起 '+done+' 首',
    t.failed.length && '失败 '+t.failed.length+' 首',t.rest.length && '剩余 '+t.rest.length+' 首'].filter(Boolean).join(' · ')
}
function forgetTask(id:number){
  tasks.value=tasks.value.filter(t=>t.id!==id)
  if(taskId.value===id) dismissBatch(true)
}
function retryTask(t:DownloadRecord, chosen:Track[], audioOnly=false){
  if(batchDownloading.value) return
  if(t.id!==taskId.value){
    batchOwner.value=undefined
    packedTracks.value=[]
  }
  taskFilter.value = '全部'
  taskId.value=t.id
  taskQuality.value=t.quality
  taskTitle.value=t.title
  taskPrefs.value={...preferences.value,...t.prefs,batchZip:!audioOnly && t.prefs.batchZip}
  batchRetryTracks.value=t.failed
  taskRest.value=t.rest
  void downloadAll(chosen,true)
}
const taskTotal = ref(0)
const taskDone = ref(0)
const taskTitle = ref('')
const taskQuality = ref(quality.value)
const taskPrefs = shallowRef(preferences.value)
const batchDownloading = ref(false)
const stopAfterTrack = ref(false)
const smartInput = ref(true)
const batchProgress = ref('')
const batchRetryTracks = shallowRef<Track[]>([])
const batchOwner = shallowRef<Track[]>()
const currentBatch = computed(() => batchOwner.value === (collection.value?.tracks ?? tracks.value))
function dismissBatch(explicit = false) {
  if (batchDownloading.value || (!explicit && isPhone.value && batchRetryTracks.value.length)) return
  tasksOpen.value = false
  batchOwner.value = undefined
}
const retryAction = ref<(() => void) | null>(null)
const errorDetail = ref('')
function reportFailure(message: string, retry: () => void, context = '') {
  const failure = describeFailure(message)
  errorDetail.value = failure.detail
  errorMessage.value = failure.connection ? failure.title : context + failure.title
  retryAction.value = retry
}
function chooseMode(next: WorkMode) {
  smartInput.value = false
  changeMode(next)
}
function useAutomaticInput() {
  changeMode('single')
  smartInput.value = true
}
const systemDark = ref(window.matchMedia?.('(prefers-color-scheme: dark)')?.matches === true)
let systemThemeMedia: MediaQueryList | null = null
let systemThemeListener: ((event: MediaQueryListEvent) => void) | null = null
const currentPalette = computed(() => palette(preferences.value.theme, systemDark.value))
const darkTheme = computed(() => !isLightPalette(currentPalette.value))
const lastDark = ref('dark')
const motionMedia = window.matchMedia?.('(prefers-reduced-motion: reduce)')
function syncMotion() { applyMotion(preferences.value.motion, !!motionMedia?.matches) }
watch(() => preferences.value.motion, syncMotion, { immediate: true })
onMounted(() => motionMedia?.addEventListener?.('change', syncMotion))
onUnmounted(() => motionMedia?.removeEventListener?.('change', syncMotion))
let themeClick: MouseEvent | undefined
watch([currentPalette, () => preferences.value.color], ([mode]) => {
  if (!isLightPalette(mode) && mode !== 'vinyl') lastDark.value = mode
  const paint = () => applyAppearance(currentPalette.value, preferences.value.color)
  if (themeClick) revealTheme(themeClick, paint)
  else paint()
}, { immediate: true, flush: 'sync' })
watch(consentOpen, (open) => {
  if (!open && localStorage.getItem('ct_cookie_consent')) tourAutoStart.value = true
})
const recentKey='ct_recent_search:'+(accountKey || 'local')
const recent=ref<string[]>([])
try {
  const data=JSON.parse(localStorage.getItem(recentKey) || '[]')
  if(Array.isArray(data)) recent.value=data.filter(q=>typeof q==='string').slice(0,8)
} catch { /* Browser storage is optional. */ }
function saveRecent(items:string[]){
  recent.value=items.slice(0,8)
  try {
    if(items.length) localStorage.setItem(recentKey,JSON.stringify(recent.value))
    else localStorage.removeItem(recentKey)
  } catch { /* Session only. */ }
}

const examples = [
  { name: '九万字', artist: '黄诗扶', id: '1335942780', cover: new URL('./assets/covers/1335942780.jpg', import.meta.url).href },
  { name: '孤勇者', artist: '陈奕迅', id: '1901371647', cover: new URL('./assets/covers/1901371647.jpg', import.meta.url).href },
  { name: '句号', artist: 'G.E.M.邓紫棋', id: '1405283464', cover: new URL('./assets/covers/1405283464.jpg', import.meta.url).href },
  { name: '错位时空', artist: '艾辰', id: '1808492017', cover: new URL('./assets/covers/1808492017.jpg', import.meta.url).href },
  { name: '悬溺', artist: '葛东琪', id: '1397345903', cover: new URL('./assets/covers/1397345903.jpg', import.meta.url).href },
  { name: '海阔天空', artist: 'Beyond', id: '1357375695', cover: new URL('./assets/covers/1357375695.jpg', import.meta.url).href },
]

const shelfKey = 'ct_shelf:' + (accountKey || 'local')
const recentShelf = ref(false)
try { recentShelf.value = localStorage.getItem(shelfKey) === 'recent' } catch { /* optional */ }
function selectShelf(value:boolean) {
  recentShelf.value = value
  try { localStorage.setItem(shelfKey, value ? 'recent' : 'examples') } catch { /* optional */ }
}
const showingRecent = computed(() => !isPhone.value && recentShelf.value && heard.value.length > 0)
const shelfCards = computed(() => showingRecent.value ? heard.value.slice(0,6).map(track=>({
  name:track.name, artist:track.artists || track.artist_string || '未知歌手', id:String(track.id), cover:track.picUrl || ''
})) : examples)
const shelfList:ResultCollection={title:'示例歌曲',tracks:examples.map(e=>({
  id:e.id,name:e.name,artists:e.artist,picUrl:e.cover
}))}
function openExample(example: typeof examples[number]) {
  const search = !isPhone.value && mode.value === 'search' && !smartInput.value
  query.value = search ? example.name : example.id
  void submitWorkbench({ mode: search ? 'search' : 'single', query: query.value, quality: quality.value })
}

function clearResults() {
  resultScroll=undefined
  directKey.value = ''
  previewFailure.value=undefined
  clearPendingSourceChange()
  tracks.value = []
  charts.value = []
  detail.value = null
  collection.value = null
  resultTitle.value = ''
  listOriginId.value = null
}

function openPlayingArtist(session: Session) {
  return openArtistBySong(session.song.id)
}
async function openArtistBySong(id:Track['id']) {
  changeMode('artist')
  clearResults()
  currentPage.value = 'home'
  smartInput.value = false
  query.value = ''
  const version = ++requestVersion
  loading.value = {mode:'artist'}
  errorMessage.value = ''
  try {
    const artist = await getArtistRadio(id)
    if (version !== requestVersion) return
    if (artist) collection.value = artist
    else errorMessage.value = '没有找到歌手信息'
  } catch {
    if (version === requestVersion) errorMessage.value = '暂时无法获取歌手热门歌曲'
  } finally {
    if (version === requestVersion) loading.value = undefined
  }
}

function changeMode(nextMode: WorkMode) {
  if (nextMode === mode.value) return
  requestVersion += 1
  loading.value = undefined
  toplistsLoading.value = false
  mode.value = nextMode
  query.value = ''
  errorMessage.value = ''
  successMessage.value = ''
  clearResults()
  if (nextMode === 'toplist') void loadToplists()
}

async function loadToplists() {
  errorMessage.value = ''
  const requestId = ++requestVersion
  loading.value = {mode:'toplist'}
  toplistsLoading.value = true
  resultTitle.value = '官方榜单'
  try {
    const nextCharts = await getToplists()
    if (requestId !== requestVersion || mode.value !== 'toplist') return
    charts.value = nextCharts
  } catch (error) {
    if (requestId === requestVersion && mode.value === 'toplist') reportFailure(getErrorMessage(error), loadToplists)
  } finally {
    if (requestId === requestVersion) {
      loading.value = undefined
      toplistsLoading.value = false
    }
  }
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '请求失败，请稍后重试'
}

function isSongIdOrLink(value: string): boolean {
  if (/^\d+$/.test(value.trim())) return true

  try {
    const input = value.trim()
    const url = new URL(input.includes('://') ? input : `https://${input}`)
    const host = url.hostname.toLowerCase()
    if (host === '163cn.tv' || host.endsWith('.163cn.tv')) return true
    if (host !== 'music.163.com' && !host.endsWith('.music.163.com')) return false

    const songId = url.searchParams.get('id') || url.hash.match(/[?&]id=(\d+)/)?.[1] || ''
    return /^\d+$/.test(songId)
  } catch {
    return false
  }
}

function isResourceIdOrLink(value: string, resource: 'playlist' | 'album' | 'artist'): boolean {
  if (/^\d+$/.test(value.trim())) return true

  try {
    const input = value.trim()
    const url = new URL(input.includes('://') ? input : `https://${input}`)
    const host = url.hostname.toLowerCase()
    if (host !== 'music.163.com' && !host.endsWith('.music.163.com')) return false
    const route = `${url.pathname}${url.hash}`.toLowerCase()
    const id = url.searchParams.get('id') || url.hash.match(/[?&]id=(\d+)/i)?.[1] || ''
    return new RegExp(`(?:^|/)${resource}(?:[?#]|$)`, 'i').test(route) && /^\d+$/.test(id)
  } catch {
    return false
  }
}

function showInvalidInputNotice(mode: Exclude<WorkMode, 'search' | 'toplist'>) {
  const requirements = {
    single: '单曲解析需要歌曲 ID 或链接',
    download: '下载需要歌曲 ID 或链接',
    playlist: '歌单解析需要歌单 ID 或链接',
    album: '专辑解析需要专辑 ID 或链接',
    artist: '歌手解析需要歌手 ID 或主页链接',
  }
  void message.info({
    content: () => h('span', { role: 'status' }, `${requirements[mode]}，按歌名请用「搜索」。`),
    key: 'workbench-input-hint',
    class: 'workbench-input-hint',
    duration: 2.5,
  })
}

function updatePreferences(value: Preferences, event?: MouseEvent) {
  themeClick = event
  preferences.value = { ...value, metaFields: [...value.metaFields] }
  themeClick = undefined
  quality.value = value.quality
  savePreferences(preferences.value)
}

function toggleTheme(event: MouseEvent) {
  updatePreferences({ ...preferences.value, theme: oppositePalette(currentPalette.value, lastDark.value) }, event)
}

function navigateSettings() { currentPage.value = 'settings'; window.scrollTo({ top: 0, behavior: motionEnabled() ? 'smooth' : 'instant' }) }
function navigateStats() { currentPage.value = 'stats'; window.scrollTo({ top: 0, behavior: motionEnabled() ? 'smooth' : 'instant' }) }
function openCookiePreferences() { consentOpen.value = true }
function restartTour() { tourResetKey.value += 1 }

function loadServerStats(): Promise<void> {
  if (statsRequest) return statsRequest
  statsLoading.value = true
  statsError.value = ''
  statsRequest = getServerStats()
    .then((value) => {
      serverStats.value = value
      statsLastUpdated.value = new Date().toTimeString().slice(0, 8)
    })
    .catch((error: unknown) => { statsError.value = getErrorMessage(error) })
    .finally(() => {
      localStats.value = loadLocalStats()
      statsLoading.value = false
      statsRequest = null
    })
  return statsRequest
}

function stopStatsPolling() {
  if (statsTimer === null) return
  window.clearInterval(statsTimer)
  statsTimer = null
}

watch(currentPage, (page) => {
  if (page === 'stats') {
    localStats.value = loadLocalStats()
    void loadServerStats()
    statsTimer = window.setInterval(() => { void loadServerStats() }, 10_000)
    return
  }
  stopStatsPolling()
}, { flush: 'sync' })

function clearBrowserStats() {
  clearLocalStats()
  localStats.value = loadLocalStats()
}

async function copyStatsEndpoint(path: string) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(path)
    } else {
      const field = document.createElement('textarea')
      field.value = path
      field.setAttribute('readonly', '')
      field.style.position = 'fixed'
      field.style.opacity = '0'
      document.body.appendChild(field)
      try {
        field.select()
        if (!document.execCommand('copy')) throw new Error('copy failed')
      } finally {
        field.remove()
      }
    }
    message.success(`已复制：${path}`)
  } catch {
    message.error('复制失败，请手动复制')
  }
}

async function submitWorkbench(value: { mode: WorkMode; query: string; quality: string }) {
  const requestId = ++requestVersion
  let submittedMode = value.mode
  const smartLinks: Array<[RegExp, WorkMode]> = [
    [/playlist\?id=(\d+)/i, 'playlist'], [/album\?id=(\d+)/i, 'album'],
    [/artist\?id=(\d+)/i, 'artist'], [/song\?id=(\d+)/i, 'single'],
  ]
  if (submittedMode !== 'download') {
    for (const [pattern, detectedMode] of smartLinks) {
      if (pattern.test(value.query)) {
        submittedMode = detectedMode
        break
      }
    }
  }
  if (mode.value !== submittedMode) {
    mode.value = submittedMode
    clearResults()
  }
  quality.value = value.quality
  errorMessage.value = ''
  successMessage.value = ''
  clearResults()
  if (submittedMode !== 'search' && submittedMode !== 'toplist') {
    const validInput = submittedMode === 'single' || submittedMode === 'download'
      ? isSongIdOrLink(value.query)
      : isResourceIdOrLink(value.query, submittedMode)
    if (!validInput) {
      workbench.value?.feedback(false)
      showInvalidInputNotice(submittedMode)
      return
    }
  }
  loading.value = {mode:submittedMode}
  toplistsLoading.value = submittedMode === 'toplist'

  try {
    if (submittedMode === 'download') {
      loading.value = undefined
      const name = value.query.replace(/^.*[\\/]/, '').slice(0, 80) || '单曲下载'
      const key = 'direct-' + value.query
      directKey.value = key
      const job = await startSingle(key, { id: value.query, name }, value.quality, false)
      if (requestId === requestVersion && job?.state.kind === 'started') successMessage.value = '已开始下载音乐'
      return
    }
    if (submittedMode === 'search') {
      resultTitle.value = '搜索结果'
      const results = await searchMusic(value.query, 30)
      if (requestId !== requestVersion || mode.value !== 'search') return
      if(value.query.length<=100 && !/https?:/i.test(value.query))
        saveRecent([value.query,...recent.value.filter(q=>q!==value.query)])
      resultFilters.value=emptyFilters()
      submittedKeyword.value = value.query
      tracks.value = results
      return
    }
    if (submittedMode === 'single') {
      listOriginId.value = null
      const details = await parseSong(value.query, value.quality)
      if (requestId !== requestVersion || mode.value !== 'single') return
      showParsedSong(details, value.quality)
      return
    }
    if (submittedMode === 'playlist' || submittedMode === 'album') {
      const id = value.query.match(/(?:playlist|album)\?id=(\d+)/i)?.[1] || value.query
      const details = await parseCollection(submittedMode, id)
      if (requestId !== requestVersion || mode.value !== submittedMode) return
      collection.value = details
      return
    }
    if (submittedMode === 'artist') {
      const id = value.query.match(/artist\?id=(\d+)/i)?.[1] || value.query
      const details = await getArtist(id)
      if (requestId !== requestVersion || mode.value !== 'artist') return
      collection.value = details
      return
    }
    const nextCharts = await getToplists()
    if (requestId !== requestVersion || mode.value !== 'toplist') return
    charts.value = nextCharts
    resultTitle.value = '官方榜单'
  } catch (error) {
    if (requestId === requestVersion) reportFailure(getErrorMessage(error), () => submitWorkbench(value))
  } finally {
    if (requestId === requestVersion) {
      loading.value = undefined
      toplistsLoading.value = false
      workbench.value?.feedback(!errorMessage.value)
    }
  }
}

function handleGlobalKeydown(event: KeyboardEvent) {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    const input = document.querySelector<HTMLInputElement>('.query-input input:not(:disabled)')
    if (!input || !input.getClientRects().length || document.querySelector('dialog[open], [aria-modal="true"]')) return
    input.focus()
    if (document.activeElement === input) event.preventDefault()
  }
}

onMounted(() => {
  if (window.location.hash === '#stats') navigateStats()
  if (historyKey) {
    history.value = loadHistory(historyKey)
    offerImport.value = loadHistory().length > 0 && !localStorage.getItem(historyKey + ':dismissed')
  }
  if (!localStorage.getItem('ct_cookie_consent')) consentOpen.value = true
  else tourAutoStart.value = true
  window.addEventListener('keydown', handleGlobalKeydown)
  document.addEventListener('pointerdown', closeHistoryOutside)
  document.addEventListener('focusin', closeHistoryOutside)
  window.addEventListener('scroll', updateBacktopVisibility, { passive: true })
  window.addEventListener('resize', updateBacktopVisibility)
  updateBacktopVisibility()
  const media = window.matchMedia?.('(prefers-color-scheme: dark)')
  if (media) {
    systemDark.value = media.matches
    const onChange = (event: MediaQueryListEvent) => { systemDark.value = event.matches }
    if (media.addEventListener) media.addEventListener('change', onChange)
    else media.addListener?.(onChange)
    systemThemeMedia = media
    systemThemeListener = onChange
  }
})
onUnmounted(() => {
  window.removeEventListener('keydown', handleGlobalKeydown)
  document.removeEventListener('pointerdown', closeHistoryOutside)
  document.removeEventListener('focusin', closeHistoryOutside)
  window.removeEventListener('scroll', updateBacktopVisibility)
  window.removeEventListener('resize', updateBacktopVisibility)
  clearPendingSourceChange()
  if (systemThemeMedia && systemThemeListener) {
    if (systemThemeMedia.removeEventListener) systemThemeMedia.removeEventListener('change', systemThemeListener)
    else systemThemeMedia.removeListener?.(systemThemeListener)
  }
  stopStatsPolling()
})

function resetWorkbench() {
  requestVersion += 1
  loading.value = undefined
  smartInput.value = true
  changeMode('single')
  query.value = ''
  errorMessage.value = ''
  successMessage.value = ''
  clearResults()
  window.scrollTo({ top: 0, behavior: motionEnabled() ? 'smooth' : 'instant' })
}

const pinnedSearch=ref(false)
function editSearch() {
  window.scrollTo({top:0,behavior:'instant'})
  document.querySelector<HTMLInputElement>('.query-input input')?.focus({preventScroll:true})
}
let lastScroll = 0
function updateBacktopVisibility() {
  const rising = window.scrollY < lastScroll
  lastScroll = window.scrollY
  pinnedSearch.value=compactHistory.value && !song.value && window.scrollY>185
  showBacktop.value = Boolean((!isPhone.value || rising) && header.value && window.scrollY > 0 && header.value.getBoundingClientRect().bottom <= 0)
}

function backToTop() {
  const reduceMotion = !motionEnabled()
  window.scrollTo({ top: 0, behavior: reduceMotion ? 'instant' : 'smooth' })
}

function clearPendingSourceChange() {
  if (changingQuality.value && detail.value && !detail.value.stageLoading) {
    detail.value.stageNotice = undefined
  }
  qualityRequestId += 1
  changingQuality.value = false
  downloadVersion.value = null
  songQualityRequest.value = null
}

async function stageQuality(session: Session, level: string) {
  // A minimized player can be a different session from the visible detail.
  const current = session.song
  if (session.stageLoading || level === current.level || !current.url) return
  session.stageLoading = true
  session.stageNotice = '正在切换至'+getQualityName(level)
  try {
    const source = await getSongSource(current.id, level)
    if (session.song !== current) return
    if (!source.url || isUnsupportedAv3a(source.type)) {
      session.stageNotice = '此音质暂时无法播放，已保留原音质'
      return
    }
    if (session === detail.value) clearPendingSourceChange()
    session.preferred = level
    session.download = undefined
    session.refreshed = false
    session.fallback = false
    session.song = { ...current, url: source.url, level: source.level || level,
      size: source.size_formatted, type: source.type ?? undefined,
      is_trial: source.is_trial, trial_duration: source.trial_duration, playbackRecovery: undefined }
    session.stageNotice = (session.song.level===level?'已切换至':'所选音质不可用，当前播放')+getQualityName(session.song.level)
  } catch {
    if (session.song === current) session.stageNotice = '音质切换失败，已保留原音质'
  } finally {
    session.stageLoading = false
  }
}

async function selectQuality(level: string, resumeAt?: number) {
  if (resumeAt === undefined && quality.value === level && (changingQuality.value || !song.value || (downloadVersion.value ?? song.value).level === level)) return
  if (resumeAt === undefined) quality.value = level
  const current = song.value
  if (!current || busy.value) return

  const requestId = ++qualityRequestId
  changingQuality.value = true
  if(detail.value && resumeAt===undefined) detail.value.stageNotice='正在切换至'+getQualityName(level)
  try {
    const source = await getSongSource(current.id, level)
    if (requestId !== qualityRequestId) return
    if (!source.url) throw new Error('当前音质暂无可用音源')

    const next: SongDetails = {
      ...current,
      playbackRecovery: resumeAt === undefined ? undefined : { position: resumeAt, revision: requestId },
      url: source.url,
      level: source.level ?? '',
      size: source.size_formatted,
      type: source.type ?? undefined,
      is_trial: source.is_trial,
      trial_duration: source.trial_duration,
    }
    if (detail.value && resumeAt === undefined) {
      detail.value.stageNotice = undefined
      detail.value.preferred = level
      detail.value.refreshed = false
      detail.value.fallback = false
      detail.value.download = undefined
    }
    if (isUnsupportedAv3a(next.type) && current.url && !isUnsupportedAv3a(current.type)) {
      downloadVersion.value = next
    } else {
      if (resumeAt === undefined) downloadVersion.value = null
      if (detail.value) detail.value.song = next
    }
    if(detail.value && resumeAt===undefined) {
      detail.value.stageNotice=downloadVersion.value
        ? (canDownload ? '播放保留'+getQualityName(current.level)+'，下载使用'+getQualityName(next.level)
          : '当前浏览器不支持所选音质，继续播放'+getQualityName(current.level))
        : (next.level===level?'已切换至':'当前播放')+(getQualityName(next.level)||'可用音质')
    }
    songQualityRequest.value = { level }
  } catch (error) {
    if (requestId === qualityRequestId) {
      if(detail.value && resumeAt===undefined) detail.value.stageNotice='音质切换失败，已保留原音质'
      songQualityRequest.value = { level, error: getErrorMessage(error) }
    }
  } finally {
    if (requestId === qualityRequestId) changingQuality.value = false
  }
}

function loadSong(track: Track) {
  resultScroll=window.scrollY
  mobilePanel.value = 'lyrics'
  listOriginId.value = String(track.id)
  if (active.value && String(active.value.song.id) === String(track.id)) {
    if (active.value.song.resume) {
      void loadSongById(track.id, track)
      return
    }
    expandPlayer()
    recordHistory(active.value.song)
  } else void loadSongById(track.id, track)
}

async function loadSongById(id: string | number, track?: Track) {
  const requestId = ++requestVersion
  const level = quality.value
  clearPendingSourceChange()
  errorMessage.value = ''
  successMessage.value = ''
  const row = document.getElementById('track-title-' + id)?.closest<HTMLElement>('.track-row')
  const origin = row?.querySelector('img')?.getBoundingClientRect()
  loading.value = {mode:'single', track, origin, level}
  if (row && motionEnabled()) {
    row.animate?.([{backgroundColor:'var(--primary-a15)'}, {backgroundColor:'transparent'}], {duration:180})
  }
  try {
    const details = await parseSong(String(id), level)
    if (requestId !== requestVersion) return
    showParsedSong(!details.pic && track?.picUrl ? { ...details, pic:track.picUrl } : details, level)
  } catch (error) {
    if (requestId === requestVersion) {
      reportFailure(getErrorMessage(error), () => loadSongById(id, track))
      if (row && resultScroll !== undefined) nextTick(() => {
        if (requestId === requestVersion && resultScroll !== undefined) window.scrollTo({top:resultScroll, behavior:'instant'})
      })
    }
  } finally {
    if (requestId === requestVersion) loading.value = undefined
  }
}

function showParsedSong(details: SongDetails, level: string) {
  if (active.value && String(active.value.song.id) === String(details.id)) {
    if (active.value.song.resume) {
      const position = active.value.song.resume.position
      active.value.song = { ...details, playbackRecovery: { position, revision: ++qualityRequestId, paused: true } }
    }
    detail.value = active.value
  } else {
    detail.value = { key: ++sessionKey, song: details, queue: [], source: '', autoplay: false }
    startQueue(detail.value, collection.value, remainingManual())
  }
  if(isPhone.value) nextTick(()=>document.querySelector('.song-result.current-detail')?.scrollIntoView?.({block:'start',behavior:'instant'}))
  songQualityRequest.value = { level }
  recordHistory(details)
}

function recordHistory(details: SongDetails) {
  history.value = addHistoryEntry(history.value, details)
  if (historyKey) saveHistory(history.value, historyKey)
}

function loadHistoryEntry(entry: TrackHistoryEntry) {
  if (mode.value !== 'single') changeMode('single')
  listOriginId.value = null
  query.value = entry.id
  void loadSongById(entry.id, {id:entry.id, name:entry.name, artists:entry.artist})
}

function decideHistoryImport(importEntries: boolean) {
  if (!historyKey) return
  if (importEntries) {
    const existing = new Set(history.value.map(entry => entry.id))
    const merged = [...history.value, ...loadHistory().filter(entry => !existing.has(entry.id))]
    if (!saveHistory(merged, historyKey)) return
    history.value = loadHistory(historyKey)
    clearHistory()
  } else {
    localStorage.setItem(historyKey + ':dismissed', '1')
  }
  offerImport.value = false
}

const confirmHeard=ref(false)
watch(showHeard,()=>{confirmHeard.value=false})
const localRecords=computed(()=>({
  search:recent.value,
  history:history.value.map(t=>[t.name,t.artist,getQualityName(t.level)].filter(Boolean).join(' · ')),
  heard:heard.value.map(t=>[t.name,t.artists].filter(Boolean).join(' · ')),
  tasks:inactiveTasks.value.map(t=>t.title+' · '+taskSummary(t)).concat(
    singles.value.filter(t => t.state.kind !== 'pending').map(t => t.track.name + ' · ' + (t.state.title || '已发起下载')))
}))
function clearLocal(key:'search'|'history'|'queue'|'heard'|'tasks'){
  if(key==='heard') {heard.value=[];return}
  if(key==='tasks'){
    for (const job of singles.value) removeSingle(job.key)
    tasks.value=tasks.value.filter(t=>batchDownloading.value && t.id===taskId.value)
    if(!batchDownloading.value) dismissBatch(true)
    return
  }
  if(key==='search') saveRecent([])
  else if(key==='history') clearRecentHistory()
  else if(active.value) manageQueue(active.value,{action:'clear'})
}
function clearRecentHistory() {
  history.value = []
  if (historyKey) clearHistory(historyKey)
}

async function returnToTracks() {
  const origin = listOriginId.value
  clearPendingSourceChange()
  detail.value = null
  listOriginId.value = null
  await nextTick()
  if (origin === null) return
  const title = document.getElementById(`track-title-${origin}`)
  title?.focus({ preventScroll: true })
  if (resultScroll!==undefined) window.scrollTo({top:resultScroll,behavior:'instant'})
  else title?.scrollIntoView?.({ block: 'center', behavior: 'instant' })
  resultScroll=undefined
  const row = title?.closest('.track-row')
  if (row) {
    row.classList.add('returned-track')
    window.setTimeout(() => row.classList.remove('returned-track'), 1600)
  }
}

async function loadChart(chart: Chart) {
  const requestId = ++requestVersion
  errorMessage.value = ''
  loading.value = {mode:'playlist'}
  try {
    const details = await parseCollection('playlist', String(chart.id))
    if (requestId === requestVersion) collection.value = details
  } catch (error) {
    if (requestId === requestVersion) reportFailure(getErrorMessage(error), () => loadChart(chart))
  } finally {
    if (requestId === requestVersion) loading.value = undefined
  }
}

function saveBlob(blob: Blob, filename: string) {
  if (typeof URL.createObjectURL !== 'function') {
    throw new Error('当前浏览器不支持保存下载文件')
  }
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000)
}

function responseFilename(filename: string | null, fallback: string, naming = preferences.value.filename) {
  return naming === 'server' && filename
    ? safeFilename(filename.replace(/^.*[\\/]/, ''))
    : fallback
}

const directKey = ref('')
const runningSingles = computed(() => singles.value.filter(job => job.state.kind === 'pending'))
const failedSingles = computed(() => singles.value.filter(job => job.state.kind === 'error'))
const visibleSingles = computed(() => singles.value.filter(job => taskFilter.value === '全部' ||
  taskFilter.value === (job.state.kind === 'pending' ? '下载中' : job.state.kind === 'error' ? '待处理' : '已结束')))

function removeSingle(key: string) {
  const job = singles.value.find(item => item.key === key)
  if (job && job.state.kind !== 'pending') discardParts(job.transfer)
  singles.value = singles.value.filter(job => job.key !== key || job.state.kind === 'pending')
  if (downloads.value[key]?.kind !== 'pending') delete downloads.value[key]
}

function trimSingles() {
  let ended = 0
  singles.value = singles.value.filter(job => ['pending', 'error'].includes(job.state.kind) || ++ended <= 10)
}

async function startSingle(key: string, track: Track, level: string, zip: boolean, details?: SongDetails) {
  if (!canDownload) return
  const existing = singles.value.find(job => job.key === key)
  if (existing?.state.kind === 'pending') return existing
  if (existing) removeSingle(key)
  const prefs = preferences.value
  singles.value.unshift({
    key, track: metadata(track), quality: level, zip, naming: prefs.filename, lyricFormat: prefs.lyricFormat,
    fields: prefs.metadata ? [...prefs.metaFields] : ['none'], transfer: {}, updated: Date.now(),
    state: { kind: 'pending', progress: { label: '正在创建任务' } },
  })
  const job = singles.value[0]
  await executeSingle(job, details)
  return job
}

function retrySingle(key: string) {
  if (!canDownload) return
  const job = singles.value.find(item => item.key === key)
  if (job?.state.kind !== 'error') return
  job.updated = Date.now()
  job.state = { kind: 'pending', progress: { label: '正在重试' } }
  void executeSingle(job)
}

async function executeSingle(job: SingleJob, details?: SongDetails) {
  const { key, track, quality: level, naming } = job
  clearTimeout(downloadTimers.get(key))
  downloads.value[key] = job.state
  let resumable = false
  const report: ReportDownload = progress => { job.state.progress = progress }
  try {
    if (details && details.level !== level && !job.transfer.token) {
      details = await parseSong(String(track.id), level)
      if (!details.url || details.level !== level) throw new Error('所选下载音质暂不可用')
    }
    const response = await downloadSongWithFilename(track.id, level, job.fields, report, job.transfer)
    const audio = response.blob
    const filename = responseFilename(response.filename, formatTrackFilename(track, audio.type, naming), naming)
    let fallback = ''
    if (job.zip) {
      report({ label: '打包 ZIP' })
      try {
        details ??= await parseSong(String(track.id), level)
        const archive = await createSingleSongArchive(details, audio, buildLyricFile(details, job.lyricFormat), naming, filename)
        saveBlob(archive, safeFilename(filename.replace(/\.[^.]+$/, '')) + '.zip')
      } catch {
        saveBlob(audio, filename)
        fallback = '《' + track.name + '》ZIP 打包失败，已改为下载音频：' + filename
      }
    } else saveBlob(audio, filename)
    job.state = fallback ? { kind: 'fallback', title: fallback } : { kind: 'started' }
    downloadTimers.set(key, setTimeout(() => {
      delete downloads.value[key]
      downloadTimers.delete(key)
    }, 2500))
  } catch (error) {
    resumable = error instanceof TemporaryDownloadError
    const reason = getErrorMessage(error)
    const failure = describeFailure(reason)
    job.state = { kind: 'error', title: failure.title, detail: failure.detail || reason }
  } finally {
    downloads.value[key] = job.state
    if (!resumable) {
      discardParts(job.transfer)
      job.transfer = {}
    }
    trimSingles()
  }
}

async function downloadTrack(track: Track) {
  return startSingle('row-' + track.id, track, quality.value, preferences.value.zipPack)
}

async function downloadAll(tracksToDownload: Track[], retry = false) {
  if (!canDownload) return
  errorMessage.value = ''
  successMessage.value = ''
  if (batchDownloading.value) return
  if (!retry) {
    taskId.value=Date.now()
    taskRest.value=[]
    batchOwner.value = collection.value?.tracks ?? tracks.value
    taskTitle.value = collection.value?.title || submittedKeyword.value || resultTitle.value || '音乐列表'
    taskQuality.value = quality.value
    taskPrefs.value = { ...preferences.value, metaFields:[...preferences.value.metaFields] }
    packedTracks.value = []
  }
  const prefs = taskPrefs.value
  const title = taskTitle.value
  const level = taskQuality.value
  const chosenIds=new Set(tracksToDownload.map(t=>String(t.id)))
  const untouched=(t:Track)=>!chosenIds.has(String(t.id))
  const remaining=retry ? batchRetryTracks.value.filter(untouched) : []
  const rest=taskRest.value.filter(untouched)
  const prior=packedTracks.value.length
  const resumed = activeBatch.value?.record.id === taskId.value ? activeBatch.value : undefined
  const previous = resumed?.record ?? (retry ? tasks.value.find(t=>t.id===taskId.value) : undefined)
  const total=previous?.total ?? prior+remaining.length+rest.length+tracksToDownload.length
  function checkpoint(processed:number){
    library.save({id:taskId.value,title,quality:level,status:'下载中',prefs,total,
      failed:remaining.concat(failed),rest:tracksToDownload.slice(processed).concat(rest)})
    activeBatch.value = {
      record: tasks.value[0], selected: tracksToDownload.slice(processed).map(metadata),
      transfers, stopping: stopAfterTrack.value,
    }
  }
  const transfers = resumed?.transfers ?? reactive<Record<string, Transfer>>({})
  function transferFor(id: Track['id']) {
    const key = 'song-' + id
    transfers[key] ??= {}
    return transfers[key]
  }
  const failed: Track[] = []
  batchRetryTracks.value = []
  taskDone.value = 0
  const alreadyDone = resumed && !prefs.batchZip ? total - remaining.length - rest.length - tracksToDownload.length : 0
  taskTotal.value = prefs.batchZip ? Math.min(MAX_COLLECTION_TRACKS,tracksToDownload.length) : alreadyDone + tracksToDownload.length
  if (tasksOpen.value) taskFilter.value = '全部'
  if (touchLayout.value) tasksOpen.value = true
  let currentTrack = ''
  const reportTransfer: ReportDownload = ({ label, percent, speed }) => {
    batchProgress.value = currentTrack + ' · ' + label + (percent == null ? '' : ' ' + percent + '%') + (speed ? ' · ' + speed : '')
  }
  const reportProgress = (track: Track, index: number, total: number) => {
    index += alreadyDone
    total += alreadyDone
    taskDone.value = index - 1
    currentTrack = `第 ${index} / ${total} 首 · ${track.name}`
    batchProgress.value = currentTrack
  }
  stopAfterTrack.value = false
  batchDownloading.value = true
  try {
    checkpoint(0)
    const fields = prefs.batchMeta ? prefs.metaFields : ['none']
    if (prefs.batchZip) {
      const result = await createCollectionArchive(
        tracksToDownload,
        level,
        fields,
        (id, selectedQuality, metaFields) => downloadSongWithFilename(id, selectedQuality, metaFields, reportTransfer, transferFor(id)),
        undefined,
        prefs.filename,
        reportProgress,
        (track,error) => failed.push(failedDownload(track,error)),
        () => stopAfterTrack.value,
      )
      saveBlob(result.archive, `${safeFilename(title)}.zip`)
      packedTracks.value = packedTracks.value.concat(result.packedTracks)
      taskDone.value = result.fileCount + failed.length
      const notes = [result.trackLimitReached ? '仅处理前 30 首' : '', result.sizeLimitReached ? '达到 100 MB 压缩上限，已停止' : ''].filter(Boolean)
      batchProgress.value = `已打包 ${result.fileCount} 首${notes.length ? `，${notes.join('，')}` : ''}`

    } else {
      const completed: Track[] = []
      for (const [index, track] of tracksToDownload.entries()) {
        if (stopAfterTrack.value) break
        reportProgress(track, index + 1, tracksToDownload.length)
        try {
          const response = await downloadSongWithFilename(track.id, level, fields, reportTransfer, transferFor(track.id))
          saveBlob(response.blob, responseFilename(response.filename, formatTrackFilename(track, response.blob.type, prefs.filename), prefs.filename))
          completed.push(track)
        } catch (error) { failed.push(failedDownload(track,error)) }
        discardParts(transferFor(track.id))
        delete transfers['song-' + track.id]
        checkpoint(index+1)
      }
      packedTracks.value = packedTracks.value.concat(completed)
      taskDone.value = alreadyDone + completed.length + failed.length
      batchProgress.value = `已发起 ${completed.length} 首歌曲下载`

    }
  } catch (error) {
    batchProgress.value = getErrorMessage(error)
    batchRetryTracks.value = stopAfterTrack.value || failed.length===taskTotal.value ? failed : tracksToDownload.slice(0,taskTotal.value).map(t =>
      failed.find(item=>String(item.id)===String(t.id)) ?? failedDownload(t,error))
  } finally {
    if (failed.length && !batchRetryTracks.value.length) {
      batchProgress.value += `，${failed.length} 首失败`
      batchRetryTracks.value = failed
    }
    if (stopAfterTrack.value) batchProgress.value += ' · 已停止'
    batchRetryTracks.value = remaining.concat(batchRetryTracks.value)
    activeBatch.value = undefined
    Object.values(transfers).forEach(discardParts)
    batchDownloading.value = false
    const processed=new Set([...packedTracks.value.slice(prior),...batchRetryTracks.value].map(t=>String(t.id)))
    taskRest.value=rest.concat(tracksToDownload.filter(t=>!processed.has(String(t.id))))
    const status=/^(已打包|已发起|歌曲超过批量压缩限制)/.test(batchProgress.value)
      ? batchProgress.value : stopAfterTrack.value ? '已停止' : '批量下载未完成'
    library.save({id:taskId.value,title,quality:level,status,prefs,total,failed:batchRetryTracks.value,rest:taskRest.value})
    if (!batchRetryTracks.value.length && !taskRest.value.length) {
      if(isPhone.value) tasksOpen.value=false
      if(!tasksOpen.value) message.success(batchProgress.value,2)
    } else if(!tasksOpen.value) {
      message.info("批量下载有待处理曲目，请查看下载任务")
    }
  }
}

watch(stopAfterTrack, stopping => {
  if (activeBatch.value) activeBatch.value.stopping = stopping
}, { flush: 'sync' })

onMounted(() => {
  const run = activeBatch.value
  if (!canDownload) {
    for (const job of singles.value) discardParts(job.transfer)
    singles.value = []
    if (run) Object.values(run.transfers).forEach(discardParts)
    activeBatch.value = undefined
    return
  }
  for (const job of singles.value) {
    if (job.state.kind === 'pending') void executeSingle(job)
    else if (job.state.kind === 'error') downloads.value[job.key] = job.state
  }
  if (run && run.selected.length && !run.stopping) {
    retryTask(run.record, run.selected)
  } else if (run) {
    Object.values(run.transfers).forEach(discardParts)
    activeBatch.value = undefined
  }
  if (runningCount.value) message.info('已恢复下载，可在下载任务中查看进度')
})

async function downloadSongDetails(details: SongDetails, pack = preferences.value.zipPack) {
  const session = detail.value
  const level = session?.fallback && session.preferred && String(session.song.id) === String(details.id)
    ? session.preferred : details.level || quality.value
  return startSingle('audio-' + details.id, asTrack(details), level, pack, details)
}

provide(trackMenuKey, {
  inQueue: track=>!!active.value?.queue.some(item=>String(item.id)===String(track.id)),
  noLyrics: track=>sessions.value.some(item=>String(item.song.id)===String(track.id) && !item.song.resume && !item.song.lyric?.trim()),
  pack: () => !!preferences.value.zipPack,
  artist: track => void openArtistBySong(track.id),
  detail: track => {
    if (String(active.value?.song.id) === String(track.id)) expandPlayer()
    else {
      currentPage.value = 'home'
      mobilePanel.value = 'lyrics'
      void loadSongById(track.id, track)
    }
  },
  download: track => void downloadTrack(track),
  lyrics: track => {
    const existing = sessions.value.find(item => String(item.song.id) === String(track.id) && !item.song.resume)
    if (existing) void downloadLyrics(existing.song)
    else void parseSong(String(track.id),quality.value).then(downloadLyrics).catch(() => message.error('暂时无法获取歌词'))
  },
})
function downloadLyrics(details: SongDetails) {
  if (!details.lyric?.trim()) { message.info('这首歌暂无可下载的歌词'); return }
  return runDownload('lyrics-' + details.id, () => {
    const file = buildLyricFile(details, preferences.value.lyricFormat)
    saveBlob(new Blob([file.content], { type: 'text/plain;charset=utf-8' }), `${safeFilename(details.name)}${file.extension}`)
  })
}

const registerBack = setupMobileBack()
const hasList = computed(()=>!!(resultTitle.value || tracks.value.length || collection.value || charts.value.length))
useBack(()=>hasList.value,resetWorkbench,10,registerBack)
useBack(()=>!!song.value,()=>hasList.value ? returnToTracks() : resetWorkbench(),20,registerBack)
let savedScroll = 0
watch(currentPage,(page,old)=>{
  if(old==='home') savedScroll=window.scrollY
  if(page==='home') nextTick(()=>window.scrollTo({ top:savedScroll, behavior:'instant' }))
},{flush:'sync'})
useBack(()=>currentPage.value!=='home',()=>{ currentPage.value='home' },30,registerBack)
useBack(()=>currentPage.value==='stats',()=>{ currentPage.value='settings' },40,registerBack)
provide(paletteKey,(ktvPalette,ktvColor=preferences.value.ktvColor,ktvEndColor=preferences.value.ktvEndColor)=>
  updatePreferences({...preferences.value,ktvPalette,ktvColor,ktvEndColor}))
</script>

<template>
  <div class="app-shell" :class="{ 'has-mini': minimized && !showResume, 'shelf-home': currentPage === 'home' && showShelf }">
    <Teleport v-if="undo" :to="undo.target">
      <div class="queue-undo" role="status">
        <span>{{ undo.text }}</span>
        <button @click="undo.restore">撤销</button>
        <button aria-label="关闭提示" @click="dismissUndo">×</button>
      </div>
    </Teleport>
    <header ref="header" class="app-topbar">
      <button class="brand-mark" type="button" aria-label="返回首页" @click="currentPage = 'home'; resetWorkbench()"><CustomerServiceOutlined /></button>
      <div class="brand-copy">
        <h1>CloudTune</h1>
        <p>音乐工作台</p>
      </div>
      <FloatingToolbar :progress="toolbarProgress" :task-count="taskCount" @tasks="tasksOpen=true" :keep-playback="!!active || !!runningCount" :account="account" :dark="darkTheme" :show-backtop="showBacktop && !(isPhone && song && currentPage==='home')" @help="tourOpen = true" @theme="toggleTheme" @reset="resetWorkbench" @settings="navigateSettings" @backtop="backToTop" />
    </header>

    <button v-if="touchLayout && runningCount" class="task-chip" @click="tasksOpen=true">
      <strong>下载中 {{ runningCount }}</strong><span>{{ batchDownloading ? batchProgress : runningSingles[0]?.track.name }}</span> ›
    </button>
    <MobileSheet v-if="tasksOpen" sheet-id="download-tasks" title="下载任务" done @close="tasksOpen=false">
      <div class="task-info">
        <div class="task-filters" v-if="!isPhone" :style="{ '--selected': taskGroups.indexOf(taskFilter) }">
          <button v-for="(label,i) in taskGroups" :key="label" :aria-pressed="taskFilter===label" @click="taskFilter=label">{{label}} {{[allCount, runningCount, pendingCount, endedCount][i]}}</button>
        </div>
        <div class="task-stats" v-else-if="allCount">
          <span>全部 {{allCount}}</span>
          <span v-if="runningCount">下载中 {{runningCount}}</span>
          <span>待处理 {{pendingCount}}</span><span>已结束 {{endedCount}}</span>
        </div>
        <template v-if="batchDownloading && (isPhone || ['全部','下载中'].includes(taskFilter))">
          <strong>{{taskTitle}} · {{getQualityName(taskQuality)}}</strong>
          <span role="status">{{batchProgress}}</span>
          <progress :value="taskDone" :max="taskTotal" aria-label="已处理曲目"/>
          <button :disabled="stopAfterTrack" @click="stopAfterTrack=true">{{stopAfterTrack?'正在完成当前歌曲':'本首结束后停止'}}</button>
        </template>
        <small v-if="storageFailed">浏览器存储不可用，刷新后可能无法恢复。请保持本页打开。</small>
        <small v-else>可切换站内页面或刷新当前标签页。服务器文件准备完成后保留 10 分钟。</small>
        <p v-if="!visibleSingles.length && !filteredTasks.length && !(batchDownloading && ['全部','下载中'].includes(taskFilter))">暂无符合条件的下载任务</p>
        <TransitionGroup name="task-card" tag="div" class="task-cards">
        <article v-for="job in visibleSingles" :key="job.key">
          <strong>{{ job.track.name }} · {{ getQualityName(job.quality) }} · {{ job.zip ? 'ZIP' : '音频' }}</strong>
          <div class="task-meta">
            <span :class="{ 'task-success': job.state.kind === 'started' }">{{ job.state.kind === 'pending' ? '下载中' : job.state.kind === 'error' ? '待处理' : '已发起下载' }}</span>
            <time>{{ taskDate.format(job.updated) }}</time>
          </div>
          <DownloadNotice :state="job.state" @retry="retrySingle(job.key)" />
          <button v-if="job.state.kind !== 'pending'" class="forget" @click="removeSingle(job.key)">移除记录</button>
        </article>
        <article v-for="t in filteredTasks" :key="t.id">
          <strong>{{t.title}} · {{getQualityName(t.quality)}} · {{t.prefs.batchZip?'ZIP':'音频'}}</strong>
          <div class="task-meta"><span :class="{unfinished:t.failed.length||t.rest.length}">{{t.status==='上次下载中断'?'已中断':t.failed.length||t.rest.length?'待处理':t.prefs.batchZip?'已完成打包':'已发起下载'}}</span>
            <time>{{taskDate.format(t.updated || t.id)}}</time></div>
          <progress v-if="t.total" :value="t.total-t.failed.length-t.rest.length" :max="t.total" aria-label="累计下载进度"/>
          <small>{{taskSummary(t)}}</small>
          <small v-if="t.total && /限制|上限|已停止|仅处理/.test(t.status)">{{t.status}}</small>
          <button v-if="t.rest.length" :disabled="batchDownloading" @click="retryTask(t,t.rest)">{{t.prefs.batchZip && !isPhone?'继续打包剩余':'继续下载剩余'}} {{t.rest.length}} 首</button>
          <button v-if="t.status.startsWith('歌曲超过批量压缩限制') && t.failed.length" :disabled="batchDownloading" @click="retryTask(t,t.failed,true)">改为逐首下载音频</button>
          <details v-if="t.failed.length">
            <summary>失败 {{t.failed.length}} 首</summary>
            <button :disabled="batchDownloading" @click="retryTask(t,t.failed)">全部重试</button>
            <button v-for="song in t.failed" :key="song.id" :disabled="batchDownloading" @click="retryTask(t,[song])">重试 · {{song.name}} / {{song.artists}}<small v-if="song.failure"> · {{song.failure}}</small></button>
          </details>
          <button class="forget" @click="forgetTask(t.id)">移除记录</button>
        </article>
        </TransitionGroup>
        <button v-if="endedCount && ['全部','已结束'].includes(taskFilter)" @click="clearFinished">清理已完成</button>
      </div>
    </MobileSheet>
    <main v-show="currentPage === 'home'" id="main-content" class="page-content" :class="{ 'compact-desktop': compactDesktop }">
      <nav v-if="compactHistory && !song && pinnedSearch" class="pinned-search" aria-label="搜索结果导航">
        <button aria-label="返回首页" @click="resetWorkbench">‹</button>
        <button @click="editSearch"><span>{{submittedKeyword}}</span><span>修改搜索</span></button>
      </nav>
      <Card class="workbench-card" :bordered="false">
        <SearchWorkbench ref="workbench" :recent="recent" @clear-recent="saveRecent([])" @remove-recent="saveRecent(recent.filter(q=>q!==$event))" :compact="compactHistory && !song"
          :class="{ 'has-playback': playing }"
          :mode="mode"
          :smart="smartInput"
          @automatic="useAutomaticInput"
          @update:mode="chooseMode"
          v-model:query="query"
          :quality="quality"
          @update:quality="selectQuality"
          :song-selected="Boolean(song)"
          :changing-quality="changingQuality"
          :busy="busy"
          :searching="loading?.mode === 'search'"
          :toplists-loading="toplistsLoading"
          @submit="submitWorkbench"
        />
      </Card>
      <button v-if="showResume && active?.song.resume" class="resume-card" @click="resumeSong(active)" :disabled="pendingId!=null">
        <img v-if="active.song.pic" :src="active.song.pic" alt="" referrerpolicy="no-referrer">
        <span><strong>{{ active.song.name }} · {{active.song.ar_name}}</strong>
          <small>{{pendingId!=null?'正在载入':'继续收听'}} · {{formatTime(active.song.resume.position)}} / {{formatTime(active.song.resume.duration)}}</small>
          <progress v-if="active.song.resume.duration" :value="active.song.resume.position" :max="active.song.resume.duration" aria-label="上次播放位置"/>
        </span><CaretRightOutlined/>
      </button>
      <section v-if="isPhone && showShelf && previousSongs.length" class="recent-strip">
        <h3>最近播放<button @click="showHeard=true">查看全部 ›</button></h3>
        <div><button v-for="t in previousSongs.slice(0,8)" :key="t.id" @click="preview(t)">
          <img v-if="t.picUrl" :src="t.picUrl" alt="" referrerpolicy="no-referrer">{{t.name}}
        </button></div>
      </section>
        <MobileSheet v-if="showHeard" title="最近播放" @close="showHeard=false">
          <div class="task-info">
            <button v-for="t in (isPhone ? previousSongs : heard)" :key="t.id" @click="showHeard=false;preview(t)">{{t.name}} · {{t.artists}}</button>
            <button v-if="!confirmHeard" @click="confirmHeard=true">清空最近播放</button>
            <template v-else>
              <small>清空本机的最近播放记录？当前播放和队列会保留。</small>
              <button @click="confirmHeard=false">取消</button>
              <button @click="showHeard=false;heard=[]">确认清空</button>
            </template>
          </div>
        </MobileSheet>
      <section v-if="showShelf" class="example-block record-shelf" aria-labelledby="examples-title">
        <h2 id="examples-title">
          <template v-if="!isPhone && heard.length">
            <button :aria-pressed="!showingRecent" @click="selectShelf(false)">示例歌曲</button>
            <button :aria-pressed="showingRecent" @click="selectShelf(true)">最近播放</button>
            <button v-if="showingRecent" class="show-heard" @click="showHeard=true">查看全部 · {{heard.length}} ›</button>
          </template>
          <template v-else>{{ mode === 'search' && !smartInput ? '试试这些歌' : '示例歌曲' }}</template>
        </h2>
        <button v-if="isPhone" class="shelf-all" @click="playList(shelfList,undefined,true)"><CaretRightOutlined/> 播放全部</button>
        <div class="record-grid">
          <div v-for="(example,index) in shelfCards" :key="example.id" class="shelf-item">
          <button class="record-card" :class="{sounding:playing && String(active?.song.id)===example.id}" @click="showingRecent ? preview(heard[index]) : openExample(example)">
            <span class="record-sleeve">
              <VinylDisc hoverable class="record-vinyl" :artwork="example.cover"
                :playing="playing && String(active?.song.id) === example.id" />
              <img v-if="example.cover" class="record-cover" :src="example.cover" referrerpolicy="no-referrer" alt="" width="360" height="360" />
              <span v-else class="record-cover missing-cover">♫</span>
            </span>
            <span class="record-caption">
              <strong>{{ example.name }}<i v-if="playing && String(active?.song.id)===example.id" class="shelf-wave" aria-label="正在播放"><b></b><b></b><b></b></i></strong>
              <span class="record-artist">{{ example.artist }}</span>
            </span>
          </button>
          <button v-if="isPhone" class="shelf-play" :aria-label="(playing && String(active?.song.id)===example.id?'暂停':'播放')+example.name"
            @click="playList(shelfList,shelfList.tracks[index])">
            <LoadingOutlined v-if="String(pendingId)===example.id" />
            <PauseOutlined v-else-if="playing && String(active?.song.id)===example.id" />
            <CaretRightOutlined v-else />
          </button>
          </div>
        </div>
      </section>
        <div v-if="offerImport" class="history-import">
          <span>此浏览器有旧版解析历史，导入到当前账号？</span>
          <Button size="small" @click="decideHistoryImport(true)">导入</Button>
          <Button size="small" type="text" @click="decideHistoryImport(false)">跳过</Button>
        </div>
        <Teleport :to="historySlot || 'body'" :disabled="!compactHistory || !historySlot">
        <component ref="historyPanel" @keydown.esc="closeHistoryPanel" :is="foldHistory ? 'details' : 'section'" v-if="(mode === 'single' || mode === 'search') && history.length" :key="compactHistory ? submittedKeyword : 'home'" :class="foldHistory ? 'folded-history' : 'history-placeholder'" aria-label="历史解析">
          <summary v-if="foldHistory">历史解析 · {{ history.length }} 首</summary>
          <div v-else class="chips-title">历史解析</div>
          <div class="history-row">
            <button v-if="history.length > 4" class="history-step" aria-label="向左查看历史" @click="scrollHistory(-1)">‹</button>
            <div ref="historyStrip" class="history-chips">
            <Button
              v-for="entry in history"
              :key="entry.id"
              type="text"
              class="example-chip history-chip"
              :title="[entry.name, entry.artist, entry.level].join(' · ')"
              :data-history-id="entry.id"
              :disabled="busy"
              @click="loadHistoryEntry(entry)"
            >{{ entry.name }} · {{ entry.artist }} · {{ entry.level }}</Button>
            </div>
            <button v-if="history.length > 4" class="history-step" aria-label="向右查看历史" @click="scrollHistory(1)">›</button>
            <Button size="small" type="link" aria-label="清除历史" @click="clearRecentHistory">清除历史</Button>
          </div>

        </component>
        </Teleport>

      <DownloadNotice v-if="directKey" :state="downloads[directKey]" @retry="retrySingle(directKey)" />
      <Alert
        v-if="errorMessage"
        class="feedback-alert"
        type="error"
        show-icon
        :message="errorMessage"
        role="alert"
      >
        <template #description>
          <Button size="small" @click="retryAction?.()">重试</Button>
          <details v-if="errorDetail" :key="errorDetail" class="technical-details">
            <summary>技术详情</summary>
            <pre>{{ errorDetail }}</pre>
          </details>
        </template>
      </Alert>
      <Alert
        v-if="successMessage"
        class="feedback-alert"
        type="success"
        show-icon
        :message="successMessage"
        role="status"
      />

      <section v-show="busy || song || collection || resultTitle || charts.length || tracks.length" class="results-area" aria-live="polite" aria-label="解析结果">
        <Transition :css="false" @leave="fadeSkeleton">
          <SongLoading ref="songLoading" v-if="loading?.track && showSongLoading" :key="loading.track.id"
            :track="loading.track" :quality="loading.level || quality" :origin="loading.origin" :with-back="listOriginId !== null" />
          <ResultSkeleton v-else-if="loading && !loading.track" :mode="loading.mode" />
        </Transition>
          <SongResult
            v-for="session in sessions"
            :key="session.key"
            :ref="el => bindPlayer(session.key, el)"
            v-show="session === detail && !busy"
            :class="{ 'current-detail': session === detail }"
            :song="session.song"
            :minimized="session === active && minimized"
            :background="session !== active && !!active"
            @expand="expandPlayer"
            @close="closePlayer"
            @play="takePlayback(session)"
            @resume="resumeSong(session)"
            @duration="seconds => rememberDuration(session, seconds)"
            @undo="undoEdit(session)" @audible="markHeard(session)"
            @media-failure="recoverMedia(session, $event)"
            @playing="value => { if (session === active) playing = value }"
            @player-error="onPlayerError(session, $event)"
            :mobile-layout="isPhone"
            v-model:mobile-panel="mobilePanel"
            :selected-quality="quality"
            :changing-quality="changingQuality || session.stageLoading"
            :stage-notice="session.stageNotice" @stage-quality="stageQuality(session, $event)"
            @select-quality="selectQuality"
            @recover="session === active && minimized ? switchTrack(asTrack(session.song), true, session, false, $event) : selectQuality(session.song.level || quality, $event)"
            :quality-request="changingQuality ? null : songQualityRequest"
            :fallback-level="canDownload && session.fallback ? session.preferred : undefined"
            :download-version="canDownload ? downloadVersion || session.download : null"
            :queue="session.queue"
            :queue-source="session.source" :radio-controls="radioControls(session)"
            :backdrop="preferences.backdrop" :focus-lyrics="preferences.focusLyrics"
            :pending-id="pendingSession === session.key ? pendingId : null"
            :preferred="session.preferred"
            @prepare="prepareNext(session,$event)"
            @extend="extendRadio(session)"
            @artist="openPlayingArtist(session)"
            @edit-queue="manageQueue(session, $event)"
            :autoplay="session.autoplay"
            :zip-pack="preferences.zipPack"
            :audio-state="downloads['audio-' + session.song.id]"
            :lyric-state="downloads['lyrics-' + session.song.id]"
            :show-back="listOriginId !== null"
            :back-label="backLabel"
            :smtc="preferences.smtc && (!active || active === session)"
            :ktv-palette="preferences.ktvPalette"
            :ktv-color="preferences.ktvColor"
            :ktv-end-color="preferences.ktvEndColor"
            :lyric-two-line="preferences.lyricTwoLine"
            :lyric-format="preferences.lyricFormat"
            @download="downloadSongDetails"
            @download-lyrics="downloadLyrics"
            @back="returnToTracks"
            @select-track="(track, auto) => switchTrack(track, auto, session)"
            @autoplay-handled="session.autoplay = false"
          />

        <div ref="resultLists" v-show="!song && (!busy || (loading?.track && !showSongLoading))" :inert="busy" :class="{ departing:loading?.track && !showSongLoading }" class="result-lists">
          <TrackList
            :queued="orderedQueue" :preview-failure="previewFailure" :current-id="active?.song.id" @locate="locateQueued" @append-all="appendCollection"
            v-if="collection"
            :title="collection.title"
            collection
            :preview-quality="quality"
            :preview-id="pendingId ?? active?.song.id"
            :preview-state="pendingId !== null ? 'loading' : playing ? 'playing' : 'paused'"
            @preview="playList(collection,$event)"
            @play-all="playList(collection,undefined,true)"
            :subtitle="collection.subtitle"
            :cover="collection.cover"
            :description="collection.description"
            :tracks="collection.tracks"
            :download-states="downloads"
            :zip-pack="preferences.zipPack"
            :zip="preferences.batchZip"
            :batch-downloading="batchDownloading"
            :can-stop="currentBatch && !stopAfterTrack"
            @stop-batch="stopAfterTrack = true"
            :packed-tracks="currentBatch ? packedTracks : undefined"
            :batch-status="currentBatch ? batchProgress : ''"
            :retry-count="currentBatch ? batchRetryTracks.length : 0"
            @retry-batch="downloadAll(batchRetryTracks,true)"
            @dismiss-batch="dismissBatch"
            @select="loadSong"
            @enqueue="enqueue"
            @download="downloadTrack"
            @download-all="downloadAll"
          />

          <TrackList
            :queued="orderedQueue" :preview-failure="previewFailure" :current-id="active?.song.id" @locate="locateQueued" @append-all="appendCollection"
            v-else-if="tracks.length"
            :title="mode === 'search' ? '“' + submittedKeyword + '”的搜索结果' : resultTitle"
            @play-filtered="playList({ title: submittedKeyword+' · 筛选结果', tracks: $event },undefined,true)"
            v-model:filters="resultFilters" :keyword="submittedKeyword" :compact-search="mode === 'search'"
            :preview-quality="quality"
            :preview-id="pendingId ?? active?.song.id"
            :preview-state="pendingId !== null ? 'loading' : playing ? 'playing' : 'paused'"
            @preview="preview"
            :tracks="tracks"
            :search-limit="mode === 'search' ? 30 : 0"
            :download-states="downloads"
            :zip-pack="preferences.zipPack"
            :zip="preferences.batchZip"
            :batch-downloading="batchDownloading"
            :can-stop="currentBatch && !stopAfterTrack"
            @stop-batch="stopAfterTrack = true"
            :packed-tracks="currentBatch ? packedTracks : undefined"
            :batch-status="currentBatch ? batchProgress : ''"
            :retry-count="currentBatch ? batchRetryTracks.length : 0"
            @retry-batch="downloadAll(batchRetryTracks,true)"
            @dismiss-batch="dismissBatch"
            @select="loadSong"
            @enqueue="enqueue"
            @download="downloadTrack"
            @download-all="downloadAll"
          />

          <Card v-else-if="charts.length" class="charts-card" :bordered="false">
            <div class="section-heading">
              <div>
                <div class="eyebrow">TOP CHARTS</div>
                <h2>{{ resultTitle }}</h2>
              </div>
              <span class="muted-copy">{{ charts.length }} 个榜单</span>
            </div>
            <div class="chart-grid">
              <Button
                v-for="(chart, index) in charts"
                :key="String(chart.id)"
                class="chart-tile"
                :aria-label="`打开榜单：${chart.name}`"
                @click="loadChart(chart)"
              >
                <img v-if="chart.coverImgUrl" :src="chart.coverImgUrl" :alt="`${chart.name} 封面`" referrerpolicy="no-referrer" />
                <span v-else class="chart-placeholder">{{ String(index + 1).padStart(2, '0') }}</span>
                <span class="chart-copy">
                  <strong>{{ chart.name }}</strong>
                  <small>{{ chart.updateFrequency || '官方榜单' }} · {{ chart.trackCount || '—' }} 首</small>
                </span>
              </Button>
            </div>
          </Card>

          <Card v-else-if="resultTitle && !errorMessage" class="empty-card" :bordered="false">
            <Empty :description="resultTitle === '搜索结果' ? '未找到相关歌曲，换个关键词试试' : '暂无可显示的内容'" />
            <Button v-if="isPhone && resultTitle==='搜索结果'" block @click="query=submittedKeyword;editSearch()">修改搜索 · {{submittedKeyword}}</Button>
          </Card>

        </div>
      </section>

      <div ref="historySlot"></div>
    </main>

    <main v-if="currentPage !== 'home'" class="page-content">
      <SettingsView :records="localRecords" :local-counts="{queue:Math.max(0,(active?.queue.length??0)-1)}" @clear-local="clearLocal" @about="footer?.showAbout()"
        :keep-playback="!!active || !!runningCount"
        v-if="currentPage === 'settings'"
        :preferences="preferences"
        @update:preferences="updatePreferences"
        @back="currentPage = 'home'"
        @navigate-stats="navigateStats"
        @open-privacy="openCookiePreferences"
        @reset-tour="restartTour"
      />
      <StatsView
        v-else
        :stats="serverStats"
        :loading="statsLoading"
        :error="statsError"
        :last-updated="statsLastUpdated"
        :local-stats="localStats"
        @back="currentPage = 'settings'"
        @refresh="loadServerStats"
        @copy-endpoint="copyStatsEndpoint"
        @clear-local="clearBrowserStats"
      />
    </main>

    <SiteFooter ref="footer" />
    <CookieConsentDialog v-model:open="consentOpen" />
    <HelpTour
      v-model:open="tourOpen"
      :auto-start="tourAutoStart"
      :reset-key="tourResetKey"
      :page="currentPage"
      :mode="mode"
      :result-target="tourResultTarget"
    />
  </div>
</template>

<style>
.task-chip, .resume-card { display:flex; align-items:center; width:100%; gap:12px; border:1px solid var(--border); background:var(--surface-raised); color:var(--primary); border-radius:16px; margin-top:12px; padding:12px 16px; text-align:left; font-size:14px }
.task-chip span,.resume-card span:first-of-type { min-width:0; flex:1; color:var(--text-2); overflow:hidden; white-space:nowrap; text-overflow:ellipsis }
.task-info { display:grid; gap:12px; overflow-wrap:anywhere; padding:8px 2px }
.task-info button { background:var(--primary-a10); border:none; color:var(--primary); min-height:44px; border-radius:12px }
.task-info .task-filters { position:relative; isolation:isolate; display:grid; grid-template-columns:repeat(4,1fr); border-radius:13px; background:var(--surface-muted); padding:3px }
.task-filters::before { content:""; position:absolute; z-index:-1; inset:3px auto 3px 3px; width:calc((100% - 6px)/4); background:var(--primary-a15); border-radius:10px; transform:translateX(calc(100% * var(--selected))); transition:transform .23s var(--glide) }
.task-cards { position:relative; display:grid; gap:12px }
.task-cards:empty { display:none }
.task-card-move,.task-card-enter-active,.task-card-leave-active { transition:transform .25s var(--glide),opacity .18s }
.task-card-enter-from { opacity:0; transform:translateY(-8px) }
.task-card-leave-active { position:absolute; width:100%; pointer-events:none }
.task-card-leave-to { opacity:0; transform:translateX(10px) }
.task-success::before { content:'✓'; display:inline-block; color:var(--ktv-end,#32b789); margin-right:5px; animation:confirm-pop .34s var(--spring) }
.task-info .task-filters button { background:transparent; color:var(--text-2); min-height:36px; font-size:13px }
.task-info .task-filters button[aria-pressed=true] { color:var(--primary) }
.task-info progress,.resume-card progress { display:block; width:100%; accent-color:var(--primary); height:6px }
.resume-card img { width:52px; height:52px; border-radius:10px }
.resume-card strong,.resume-card small { display:block; overflow:hidden; text-overflow:ellipsis; margin-bottom:4px }
.resume-card strong { color:var(--text-strong) }
.task-chip { width:calc(100% - 28px); margin-inline:auto }
body:has(.resume-card) .mini-player { display:none }
@media(max-width:800px){ .key-hint { max-width:92vw; white-space:normal; overflow-wrap:anywhere } }
.task-stats,.task-meta { display:flex; align-items:center; justify-content:space-between; gap:6px; font-size:12px; color:var(--text-2); font-variant-numeric:tabular-nums }
.task-meta span { color:var(--primary) }
.task-meta .unfinished { color:var(--text-strong); font-weight:600 }
.task-info article { display:grid; gap:7px; background:var(--surface-muted); border-radius:16px; padding:14px }
.task-info small { color:var(--text-2) }
.task-info details button { width:100%; margin-top:6px }
.task-info summary { padding:10px 0 }
.task-info .forget,.recent-strip button { color:var(--text-2); background:none; border:0; padding:0; text-align:left; font-size:13px }
.task-info .forget { justify-self:end }
.record-shelf h2 button { border:0; background:transparent; font:inherit; padding:0; color:var(--text-2); cursor:pointer }
.record-shelf h2 button[aria-pressed=true] { color:var(--text-strong); box-shadow:inset 0 -2px var(--primary) }
.record-shelf h2 button:hover { color:var(--primary) }
.record-shelf h2 .show-heard { font-size:14px; order:2; color:var(--primary) }
.record-shelf .missing-cover { display:grid; place-items:center; aspect-ratio:1; background:var(--surface-raised); color:var(--primary); font-size:32px }
.recent-strip { margin-top:24px }
.recent-strip h3 { display:flex; align-items:center; justify-content:space-between; font-size:18px }
.recent-strip div { display:flex; gap:14px; overflow:auto; scrollbar-width:none; scroll-snap-type:x proximity }
.recent-strip div button { flex:0 0 86px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; scroll-snap-align:start }
.recent-strip img { width:100%; aspect-ratio:1; border-radius:13px; display:block; margin-bottom:6px }
</style>
