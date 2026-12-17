<script setup lang="ts">
import { spectrumMode, useSpectrum } from '../utils/spectrum'
import { motionEnabled } from '../utils/motion'
import { useDownloadPermission } from '../utils/downloadPermission'
import { usePhone } from '../utils/usePhone'
import { useBack } from '../utils/mobileBack'
import MobileSheet from './MobileSheet.vue'

import { touchTrack } from '../utils/touchTrack'
import { reconcileOrder, type QueueEdit } from '../utils/playQueue'
import { albumCovers, defaultSleeve } from '../utils/albumCover'
import CoverViewer from './CoverViewer.vue'
import { getLyricLines, getCurrentLyricIndex } from '../utils/lyrics'
import { offsetKey } from '../utils/playerContext'
import { localChoice, miniLine, fade } from '../utils/playerPrefs'
import VinylDisc from './VinylDisc.vue'
import TrackPreview from './TrackPreview.vue'
import PicturePlayer from './PicturePlayer.vue'
import { useFloatingPlayer } from '../utils/floatingPlayer'
import { EyeInvisibleOutlined, ExportOutlined, HolderOutlined, MoreOutlined, QuestionCircleOutlined } from '@ant-design/icons-vue'
import MiniQueue from './MiniQueue.vue'
import PlaybackModeIcon from './PlaybackModeIcon.vue'
import LyricPanel from './LyricPanel.vue'
import { formatTime } from '../utils/formatTime'
import { qualityOptions } from '../utils/quality'
import PlayerProgress from './PlayerProgress.vue'
import VolumeControl from './VolumeControl.vue'
import { createPlayerVolume, playerVolumeKey } from '../utils/playerVolume'
import { ktvColors } from '../utils/ktvPalette'
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  CloseOutlined, FullscreenOutlined, FullscreenExitOutlined, CustomerServiceOutlined,
  DownOutlined, UpOutlined, ExclamationCircleOutlined,
  ReloadOutlined,
  StepBackwardOutlined,
  StepForwardOutlined,
} from '@ant-design/icons-vue'
import type { SongDetails, Track } from '../types/music'
import { getQualityName, isUnsupportedAv3a } from '../utils/quality'

type LoopMode = 'off' | 'all' | 'one'

const canDownload = useDownloadPermission()
const props = withDefaults(defineProps<{
  song: SongDetails
  queue?: Track[]
  queueSource?: string
  pendingId?: Track['id'] | null
  focusLyrics?: boolean
  backdrop?: 'flow' | 'cover' | 'theme' | 'plain'
  preferred?: string
  stageNotice?: string
  stopAfterTrack?: boolean
  refreshing?: boolean
  autoplay?: boolean
  minimized?: boolean
  lyricTwoLine?: boolean
  background?: boolean
  preservePlaybackOnSourceChange?: boolean
  smtc?: boolean
  ktvPalette?: string
  ktvColor?: string
  ktvEndColor?: string
}>(), {
  queue: () => [],
  autoplay: false,
  lyricTwoLine: true,
  smtc: false,
  ktvPalette: 'sea',
  ktvColor: '',
  ktvEndColor: '#62edac',
})

const emit = defineEmits<{
  queue: []
  resume: []
  duration: [seconds: number]
  audible: []
  mediaFailure: [position: number]
  editQueue: [edit: QueueEdit]
  prepare: [track?: Track]
  extend: []
  artist: []
  play: []
  expand: []
  close: []
  playing: [value: boolean]
  seek: [seconds: number]
  timeUpdate: [seconds: number]
  error: [message: string]
  selectTrack: [track: Track, autoplay: boolean]
  recover: [position: number]
  stageQuality: [level: string]
  switchQuality: []
  autoplayHandled: []
}>()

const audio = ref<HTMLAudioElement | null>(null)
const playing = ref(false)
const stage = ref<HTMLDialogElement | null>(null)
const immersive = ref(false)
const drawerOpen = ref(false)
const viewer = ref<InstanceType<typeof CoverViewer>>()
const phone = usePhone()
const touchStage = usePhone(true)
const foldChoice = localChoice('folded',['no','yes'] as const)
const folded = computed({
  get: () => !phone.value && foldChoice.value === 'yes',
  set: value => { foldChoice.value = value ? 'yes' : 'no' }
})
const {bar, position, menu, start, move, end, reset} = useFloatingPlayer(folded)
const picture = ref<InstanceType<typeof PicturePlayer>>()
const drawer = ref<InstanceType<typeof MiniQueue>>()
const miniQueue = ref<InstanceType<typeof MiniQueue>>()
const helpOpen = ref(false)
const full = ref(false)
const fullscreenAvailable = !!document.fullscreenEnabled
const fullError = ref(false)
const visible = ref(!document.hidden)
const { visualizer, spectrumActive } = useSpectrum(audio, playing, visible, computed(() => immersive.value || !!props.minimized), phone)
const directPlayback = ref(false)
const anonymousAudio = computed(() => !directPlayback.value && spectrumMode(props.song.url) === 'anonymous')
// Slow only the background layer, leaving the record and controls independent.
const coasting = ref(false)
watch([playing, visible, immersive], ([running, shown, open], _, cleanup) => {
  coasting.value = false
  if (!shown || !open) return
  const drift = stage.value?.getAnimations?.({subtree:true}).find(a =>
    'animationName' in a && String(a.animationName).includes('drift'))
  if (!drift) return
  if (running) { drift.playbackRate = 1; return }
  coasting.value = true
  const start = performance.now()
  let frame:number
  function slow(now:number) {
    const remaining = 1 - (now - start) / 500
    if (remaining <= 0) { coasting.value = false; return }
    drift!.updatePlaybackRate(remaining ** 2)
    frame = requestAnimationFrame(slow)
  }
  frame = requestAnimationFrame(slow)
  cleanup(() => cancelAnimationFrame(frame))
})
function visibility() {
  visible.value = !document.hidden
  if (document.hidden && ramp) { if (playing.value) stopRamp(); else pauseAudio() }
}
function fullscreenChanged() {
  full.value = !!document.fullscreenElement
  if (!full.value) ownsFullscreen = false
}
let ownsFullscreen = false
async function fullscreen() {
  if (!fullscreenAvailable) return
  fullError.value = false
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else {
      if (!immersive.value) enterStage()
      await document.documentElement.requestFullscreen()
      ownsFullscreen = true
    }
  } catch { fullError.value = true }
}
function releaseFullscreen() {
  if (ownsFullscreen && document.fullscreenElement) void document.exitFullscreen().catch(() => {})
  ownsFullscreen = false
}
onMounted(() => {
  document.addEventListener('visibilitychange',visibility)
  document.addEventListener('fullscreenchange',fullscreenChanged)
})
onBeforeUnmount(() => {
  releaseFullscreen()
  document.removeEventListener('visibilitychange',visibility)
  document.removeEventListener('fullscreenchange',fullscreenChanged)
})
function showQueue() {
  if (immersive.value) drawer.value?.toggle()
  else if (props.minimized) {
    folded.value = false
    nextTick(() => miniQueue.value?.toggle())
  } else if (phone.value) phoneQueue.value?.toggle()
  else if (props.queue.length) emit('queue')
}
function volumeStep(step:number) {
  sound.set(Math.min(1, Math.max(0, Math.round((sound.audible + step) * 100) / 100)),sound.audible)
}
function wheel(e:WheelEvent) {
  if (!folded.value || e.ctrlKey || !e.deltaY) return
  e.preventDefault()
  volumeStep(e.deltaY > 0 ? -.05 : .05)
}
const tint = ref('')
const secondaryTint = ref('')
function changeStageQuality(event: Event) {
  const select = event.target as HTMLSelectElement
  emit('stageQuality', select.value)
  select.value = props.song.level
  select.blur()
  holdControls(false)
}
function sampleCover(event: Event) {
  const art = event.target as HTMLImageElement
  if (art.getAttribute('src') !== artwork.value) return
  // Only sample readable pixels. Cross-origin artwork still supplies the blurred backdrop.
  try {
    const canvas = document.createElement('canvas')
    canvas.width = 2
    canvas.height = 1
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.drawImage(art, 0, 0, 2, 1)
    const [r,g,b,,r2,g2,b2] = ctx.getImageData(0,0,2,1).data
    const tintColor = (rgb:number[], alpha:number) =>
      'rgba(' + rgb.map(v => Math.round(24 + v * .81)).join(',') + ',' + alpha + ')'
    secondaryTint.value = tintColor([r2,g2,b2],.16)
    tint.value = tintColor([r,g,b],phone.value ? .46 : .34)
  } catch { tint.value = secondaryTint.value = '' }
}
watch(() => props.minimized, () => { menu.value = false })
watch([bar,phone,()=>props.song.name,()=>props.minimized],(_,__,cleanup)=>{
  const el=bar.value?.querySelector<HTMLElement>('.mini-title')
  if(!el || !phone.value) return
  const update=()=>measureTitle(el)
  update()
  if(typeof ResizeObserver==='undefined') return
  const observer=new ResizeObserver(update)
  observer.observe(el)
  cleanup(()=>observer.disconnect())
},{flush:'post'})
function measureTitle(el: HTMLElement) {
  const distance = (el.querySelector("strong")?.scrollWidth ?? el.scrollWidth) - el.clientWidth
  el.style.setProperty('--shift', -distance + 'px')
  el.classList.toggle('long', distance > 1)
}
let stageScroll=0
const sleeve = ref<HTMLImageElement>()
let closingStage = false
function coverBounds() {
  const cover = props.minimized ? bar.value?.querySelector('.mini-cover') : sleeve.value
  const rect = cover?.getBoundingClientRect()
  return rect && rect.width && rect.bottom > 0 && rect.top < innerHeight ? rect : undefined
}

// Animate the existing artwork in the top layer without moving the audio element.
let coverFlight: Animation | undefined
function moveCover(panel: HTMLDialogElement, origin: DOMRect | undefined, reverse: boolean) {
  const art = panel.querySelector<HTMLElement>('.stage-art')
  const interrupted = reverse && art && coverFlight?.playState === 'running'
    ? getComputedStyle(art).transform : 'none'
  coverFlight?.cancel()
  const target = art?.querySelector('.stage-sleeve:not([inert])')?.getBoundingClientRect()
  if (!art?.animate || !origin || !target?.width || target.width < 75) return
  const dx = origin.left - target.left
  const dy = origin.top - target.top
  const transform = 'translate(' + dx + 'px,' + dy + 'px) scale(' + origin.width / target.width + ')'
  const home = { transform, transformOrigin:'top left' }
  const expanded = { transform:interrupted, transformOrigin:'top left' }
  coverFlight = art.animate(reverse ? [expanded, home] : [home, expanded], {
    duration: reverse ? (phone.value ? 265 : 320) : (phone.value ? 380 : 465),
    easing: reverse ? 'cubic-bezier(.4,0,.22,1)' : 'cubic-bezier(.2,.75,.22,1)',
    fill: reverse ? 'forwards' : 'none',
  })
}

function enterStage() {
  const panel = stage.value
  if (!panel || panel.open) return
  stageScroll = window.scrollY
  const origin = motionEnabled() ? coverBounds() : undefined
  panel.showModal()
  immersive.value = true
  panel.focus({ preventScroll: true })
  if (!motionEnabled()) return
  panel.animate?.([{ opacity:0 }, { opacity:1 }], { duration:280, easing:'ease-out' })
  nextTick(() => {
    if (!panel.open || closingStage) return
    moveCover(panel, origin, false)
    const compact = phone.value
    for (const [index, selector] of ['.stage-lyrics', '.stage-footer'].entries()) {
      panel.querySelector(selector)?.animate?.([
        { opacity:0, transform:compact ? 'translateY(6px)' : 'translateY(12px)' },
        { opacity:1, transform:'none' },
      ], { duration:compact ? 240 : 315, delay:(compact ? 80 : 125) + index * 55,
        easing:'cubic-bezier(.22,.75,.24,1)', fill:'backwards' })
    }
  })
}
function leaveStage() {
  const panel = stage.value
  if (!panel?.open || closingStage) return
  if (!motionEnabled() || !panel.animate) return panel.close()
  closingStage = true
  if (!down.value) moveCover(panel, coverBounds(), true)
  const fadeOut = panel.animate([{ opacity:1 }, { opacity:0, translate:down.value ? '0 18%' : '0 0' }],
    { duration:down.value ? 165 : phone.value ? 265 : 320, easing:'ease-in' })
  const close = () => { if (panel.open) panel.close(); closingStage = false }
  fadeOut.finished.then(close, close)
}
function exitStage() {
  coverFlight?.cancel()
  coverFlight = undefined
  if(phone.value && props.minimized && !reduced()){
    bar.value?.animate?.([{opacity:.4,translate:'0 12px'},{opacity:1,translate:'0 0'}],{duration:210,easing:'ease-out'})
  }
  pure.value=false
  stageMenu.value=false
  if(touchStage.value) window.scrollTo({top:stageScroll,behavior:'instant'})
  releaseFullscreen()
  helpOpen.value = false
  drawerOpen.value = false
  immersive.value = false
}
const loading = ref(false)
const buffering = computed(() => loading.value && playing.value)
const playTitle = computed(() => buffering.value ? '正在缓冲，点击暂停' : playing.value ? '暂停（空格）' : '播放（空格）')
const playbackError = ref<{ message: string; unsupportedFormat: boolean; refreshSource: boolean } | null>(null)
const quietStage=ref(false)
watch([immersive,playing,drawerOpen,buffering,playbackError],()=>{quietStage.value=false})
function blankTap(e:MouseEvent){
  if(!touchStage.value || !playing.value || buffering.value || playbackError.value) return
  const el=e.target as HTMLElement
  if(el.closest('button,select,input,a,.stage-art,.stage-title,.stage-header,.stage-footer,.phone-sheet,.queue-panel,.queue-pop,.sheet-shade')) return
  quietStage.value=!quietStage.value
}
const pure = ref(false)
function togglePure() {
  if (!immersive.value || touchStage.value || playbackError.value) return
  pure.value = !pure.value
  stage.value?.focus({preventScroll:true})
  wakeControls()
  flash(pure.value ? '纯净模式 · 按 H 退出' : '已退出纯净模式')
}
const controlsHidden = ref(false)
let hideTimer: ReturnType<typeof setTimeout> | undefined
let holdingControl = false
const showPureExit = ref(false)
function revealPureExit() {
  if (!pure.value) return
  showPureExit.value = true
  clearTimeout(hideTimer)
  hideTimer = setTimeout(() => { showPureExit.value = false }, 1800)
}
function wakeControls() {
  if (pure.value) {
    controlsHidden.value = true
    return
  }
  showPureExit.value = false
  controlsHidden.value = false
  clearTimeout(hideTimer)
  if (touchStage.value || !immersive.value || !playing.value || buffering.value || playbackError.value || holdingControl || drawerOpen.value) return
  hideTimer = setTimeout(() => {
    if (!helpOpen.value && !stage.value?.querySelector('button:focus-visible, input:focus-visible, select:focus, .sync-box')) controlsHidden.value = true
  }, 3000)
}
function holdControls(held: boolean) {
  holdingControl = held
  wakeControls()
}
watch([immersive, playing, buffering, playbackError, drawerOpen, touchStage], () => {
  if (touchStage.value || playbackError.value) pure.value = false
  if (!immersive.value) holdingControl = false
  wakeControls()
})
onBeforeUnmount(() => clearTimeout(hideTimer))

// Swap the sleeve and record together once the image is usable. Tracks can share a cover.
const artwork = ref(defaultSleeve)
const originalCover = ref('')
const queueCover = computed(() => props.queue.find(track => String(track.id) === String(props.song.id))?.picUrl)
const artworkId = ref(String(props.song.id))
const exchangeDirection = ref(1)
const quickExchange = ref(false)
let lastExchange = -Infinity
let requestedStep: { id: string; offset: number } | undefined
watch(() => String(props.song.id), (id, old) => {
  const index = (key: string) => props.queue.findIndex(track => String(track.id) === key)
  if (requestedStep?.id === id) exchangeDirection.value = requestedStep.offset
  else {
    const to = index(id)
    exchangeDirection.value = to >= 0 && to < index(old) ? -1 : 1
  }
  requestedStep = undefined
  const now = performance.now()
  quickExchange.value = now - lastExchange < (phone.value ? 580 : 740)
  lastExchange = now
})
const exchangeStyle = computed(() => ({
  '--step': exchangeDirection.value,
  '--exchange': quickExchange.value ? '285ms' : phone.value ? '580ms' : '740ms',
}))
watch([() => String(props.song.id), () => props.song.pic, queueCover], ([id, url, alternate], _, cleanup) => {
  const choices = albumCovers(url, alternate)
  const commit = (preview: string, full: string) => {
    artwork.value = preview
    originalCover.value = full
    artworkId.value = id
    if (!full) tint.value = secondaryTint.value = ''
  }
  if (choices[0]?.preview === artwork.value) return commit(artwork.value, choices[0].full)

  // Keep the previous sleeve mounted until a replacement is ready. A late
  // response must never replace a more recent track, even after a retry.
  let cancel: (() => void) | undefined
  cleanup(() => cancel?.())
  function tryNext() {
    const choice = choices.shift()
    if (!choice) return commit(defaultSleeve, '')
    const image = new Image()
    image.referrerPolicy = 'no-referrer'
    const timer = window.setTimeout(failed, 6000)
    let active = true
    const release = () => {
      active = false
      cancel = undefined
      clearTimeout(timer)
      image.onload = image.onerror = null
    }
    cancel = release
    function failed() {
      if (!active) return
      release()
      tryNext()
    }
    image.onload = () => {
      if (!active) return
      release()
      commit(choice.preview, choice.full)
    }
    image.onerror = failed
    image.src = choice.preview
  }
  tryNext()
}, { immediate:true })

watch(artwork, () => { if (ownsMediaSession) registerMediaSession() })

function retireSleeve(el: Element) {
  el.setAttribute('inert', '')
  el.setAttribute('aria-hidden', 'true')
}

const unsupportedFormat = computed(() => playbackError.value?.unsupportedFormat === true)
const playButton = computed(() => ({
  'aria-label': playing.value ? '暂停' : '播放',
  'aria-busy': buffering.value,
  title: playTitle.value,
  disabled: (!props.song.url && !props.song.resume) || unsupportedFormat.value,
}))
const currentTime = ref(props.song.resume?.position ?? 0)
const duration = ref(props.song.resume?.duration ?? 0)
const buffered = ref<[number,number][]>([])
function updateRanges() {
  const ranges = audio.value?.buffered
  buffered.value = ranges ? Array.from({length:ranges.length},(_,i) => [ranges.start(i),ranges.end(i)] as [number,number]) : []
}
watch(() => props.song.url, () => { buffered.value = [] })
const lyricDelay = inject(offsetKey,ref(0))
const miniLines = computed(() => props.minimized && miniLine.value !== '歌手'
  ? getLyricLines(props.song.lyric || '', '', props.song.yrc) : [])
const miniCaption = computed(() => {
  if (!miniLines.value.length || (miniLine.value === '交替' && Math.floor(currentTime.value/6)%2 === 0)) return ''
  const index = getCurrentLyricIndex(miniLines.value,(currentTime.value-lyricDelay.value)*1000)
  return miniLines.value[index]?.text || ''
})
function cycleLine() {
  miniLine.value = miniLine.value === '歌手' ? '歌词' : miniLine.value === '歌词' ? '交替' : '歌手'
}
const qualityInfo = computed(() => [
  '实际音质 · ' + (getQualityName(props.song.level) || '未知'),
  props.preferred && props.preferred !== props.song.level && '所选音质 · ' + getQualityName(props.preferred),
  props.song.type?.toUpperCase(), props.song.size, duration.value && formatTime(duration.value)
].filter(Boolean).join('  ·  '))
const pending = computed(() => props.pendingId == null ? undefined : props.queue.find(t => String(t.id) === String(props.pendingId)))
const sound = inject(playerVolumeKey, createPlayerVolume, true)
const extras = ref(false)
watch([() => props.minimized, immersive, () => props.song.id], () => { extras.value = false })
const phoneQueue = ref<InstanceType<typeof MiniQueue>>()
const stageView = localChoice('mobile_stage',['record','lyrics'] as const)
function switchView() {
  stageView.value = stageView.value === 'record' ? 'lyrics' : 'record'
  wakeControls()
}
const slide = ref(0)
const neighbor = computed(()=>slide.value<0 ? nextTrack.value : previousTrack.value)
const miniTouch = touchTrack({
  progress(dx,row) {
    if(!phone.value || pending.value) return
    const available=dx<0 ? nextTrack.value : previousTrack.value
    const limit=row.clientWidth*.85
    slide.value=Math.max(-limit,Math.min(limit,available ? dx : dx*.17))
  },
  finish(){ slide.value=0 },
  swipe(direction) {
    if (phone.value && !pending.value && (direction === 1 ? nextTrack.value : previousTrack.value)) selectAdjacent(direction)
  },
  hold() { if (phone.value) menu.value = true },
})
const shuffled = ref(props.queue.length > 1 && !!props.song.resume?.modes.shuffle.length)
const loopMode = ref<LoopMode>(shuffled.value ? 'off' : props.song.resume?.modes.loop === 'one' ? 'one' : 'all')
const shuffleOrder = ref<number[]>(props.song.resume?.modes.shuffle ?? [])
let ownsMediaSession = false
let autoplayAttemptedFor = ''
let lyricTicker: ReturnType<typeof setInterval> | undefined
let pendingPlayback: { position: number; playing: boolean } | null = null

const queueIndex = computed(() => props.queue.findIndex((track) => String(track.id) === String(props.song.id)))
const trialLabel = computed(() => {
  if (!props.song.is_trial) return ''
  const seconds = props.song.trial_duration || duration.value
  return `试听 ${formatTime(seconds)}`
})

const playerStyle = computed(() => {
  const { start, end } = ktvColors(props.ktvPalette, props.ktvColor, props.ktvEndColor)
  return { '--wave-start': start, '--wave-end': end }
})

function clearMediaSession() {
  if (!ownsMediaSession) return
  ownsMediaSession = false
  const session = typeof navigator !== 'undefined' ? navigator.mediaSession : undefined
  if (!session) return
  for (const action of ['play', 'pause', 'seekto', 'seekbackward', 'seekforward'] as MediaSessionAction[]) {
    try { session.setActionHandler(action, null) } catch { /* Partial Media Session implementations are optional. */ }
  }
  try { session.metadata = null } catch { /* Metadata may be read-only in older browsers. */ }
}

function seekTo(seconds: number) {
  const max = Number.isFinite(duration.value) && duration.value > 0 ? duration.value : Infinity
  const target = Math.max(0, Math.min(max, seconds))
  if (pendingPlayback) pendingPlayback.position = target
  else if (audio.value) audio.value.currentTime = target
  currentTime.value = target
  emit('seek', target)
  emit('timeUpdate', target)
}

// The gain envelope is local to this element and never writes to saved volume.
const gain = ref(1)
let ramp = 0
function rampGain(to:number, done?:()=>void) {
  cancelAnimationFrame(ramp)
  const from = gain.value
  const start = performance.now()
  function tick(now:number) {
    const t = Math.max(0,Math.min(1,(now-start)/180))
    gain.value = from + (to-from)*t
    if (t < 1) ramp = requestAnimationFrame(tick)
    else { ramp = 0; done?.() }
  }
  ramp = requestAnimationFrame(tick)
}
function stopRamp() { cancelAnimationFrame(ramp); ramp = 0; gain.value = 1 }
async function playAudio(): Promise<boolean> {
  const element = audio.value
  const song = props.song
  if (song.resume) {
    emit('resume')
    return false
  }
  if (!element || !song.url || unsupportedFormat.value) return false
  if (pendingPlayback) {
    pendingPlayback.playing = true
    playing.value = true
    return true
  }
  playbackError.value = null
  // Reflect the user's play intent immediately so the record and controls do not
  // wait for a browser-specific media event before entering the playing state.
  loading.value = element.readyState < 3
  playing.value = true
  emit('play')
  try {
    if (fade.value === '开' && !document.hidden) {
      if (!ramp) gain.value = 0
      element.volume = gain.value * sound.volume
      rampGain(1)
    } else stopRamp()
    await element.play()
    return true
  } catch {
    if (element.error && (retryDirect(element) || (directPlayback.value && element.crossOrigin))) return true
    if (!playing.value || song.url !== props.song.url || String(song.id) !== String(props.song.id) || element !== audio.value) return false
    playing.value = false
    loading.value = false
    if (element.error) {
      reportPlaybackError('音频加载失败，可以重新获取链接后继续播放。', true)
      emit('mediaFailure', currentTime.value)
    }
    else reportPlaybackError('播放失败，请点击播放按钮重试')
    return false
  }
}

function pauseAudio() {
  stopRamp()
  if (pendingPlayback) pendingPlayback.playing = false
  audio.value?.pause()
  playing.value = false
}

function togglePlayback() {
  if (!playing.value) { void playAudio(); return }
  if (fade.value === '开' && audio.value && !audio.value.paused && !document.hidden) {
    playing.value = false
    rampGain(0,pauseAudio)
  } else pauseAudio()
}

function replay() {
  seekTo(0)
  void playAudio()
}

function registerMediaSession() {
  const session = typeof navigator !== 'undefined' ? navigator.mediaSession : undefined
  if (!props.smtc || !session) {
    clearMediaSession()
    return
  }

  clearMediaSession()
  try {
    ownsMediaSession = true
    const Metadata = globalThis.MediaMetadata
    if (Metadata) {
      session.metadata = new Metadata({
        title: props.song.name || '未知歌曲',
        artist: props.song.ar_name || '',
        album: props.song.al_name || '',
        artwork: [{ src: artwork.value, type: artwork.value === defaultSleeve ? 'image/svg+xml' : 'image/jpeg' }],
      })
    }
    session.setActionHandler('play', () => { void playAudio() })
    session.setActionHandler('pause', pauseAudio)
    session.setActionHandler('seekto', (details) => seekTo(details.seekTime ?? 0))
    session.setActionHandler('seekbackward', (details) => seekTo(Math.max(0, currentTime.value - (details.seekOffset ?? 10))))
    session.setActionHandler('seekforward', (details) => seekTo(Math.min(duration.value || Infinity, currentTime.value + (details.seekOffset ?? 10))))
  } catch {
    clearMediaSession()
  }
}

function updateTime() {
  const element = audio.value
  if (!element || pendingPlayback) return
  currentTime.value = element.currentTime
  emit('timeUpdate', element.currentTime)
}

function stopLyricTicker() {
  if (lyricTicker) clearInterval(lyricTicker)
  lyricTicker = undefined
}

function startLyricTicker() {
  if (lyricTicker || (props.minimized && !immersive.value)) return
  lyricTicker = setInterval(() => {
    const element = audio.value
    if (!element || element.paused || element.ended) {
      stopLyricTicker()
      return
    }
    updateTime()
  }, 20)
}

function onMediaPlay(event: Event) {
  if (event.currentTarget !== audio.value) return
  playing.value = true
  startLyricTicker()
}

function onMediaPause(event: Event) {
  if (event.currentTarget !== audio.value || pendingPlayback) return
  playing.value = false
  stopLyricTicker()
}

function onSeeked() {
  updateTime()
}

function updateDuration() {
  if (!audio.value || !Number.isFinite(audio.value.duration)) return
  duration.value = audio.value.duration
  emit('duration', duration.value)
}

function onLoadedMetadata(event: Event) {
  if (event.currentTarget !== audio.value) return
  updateDuration()
  const restore = pendingPlayback
  if (!restore) return
  pendingPlayback = null
  loading.value = false
  // A replacement can be a shorter preview. Starting that clip at the end would skip it.
  seekTo(restore.position < duration.value ? restore.position : 0)
  if (restore.playing) void playAudio()
}

function reportPlaybackError(fallback: string, refreshSource = false) {
  const unsupportedFormat = isUnsupportedAv3a(props.song.type, audio.value)
  const message = unsupportedFormat
    ? '当前浏览器不支持臻音全景声（AV3A）在线播放，' + (canDownload ? '可下载该音质，或' : '请') + '切换到标准、极高、无损音质播放'
    : fallback
  playbackError.value = { message: refreshSource && navigator.onLine === false ? '网络已断开，已保留播放进度' : message, unsupportedFormat, refreshSource }
  if (!refreshSource) emit('error', message)
}

// A CDN may stop permitting anonymous media requests. Retry once with a
// fresh native element, preserving user intent and the current position.
function retryDirect(element: HTMLAudioElement) {
  if (element !== audio.value || !anonymousAudio.value || !element.crossOrigin) return false
  pendingPlayback ??= { position: currentTime.value, playing: playing.value }
  directPlayback.value = true
  return true
}

function onError(event: Event) {
  if (event.currentTarget !== audio.value || !props.song.url || !audio.value?.getAttribute('src')) return
  if (retryDirect(audio.value)) return
  const shouldRecover = playing.value || pendingPlayback?.playing || (!!props.autoplay && !playbackError.value)
  const failedAt = pendingPlayback?.position ?? currentTime.value
  pendingPlayback = null
  playing.value = false
  stopLyricTicker()
  loading.value = false
  reportPlaybackError('音频加载失败，可以重新获取链接后继续播放。', true)
  if (shouldRecover) emit('mediaFailure', failedAt)
}

function createShuffleOrder(): number[] {
  const current = queueIndex.value
  const indices = props.queue.map((_, index) => index)
  const priority = indices.filter(i => i > current && props.queue[i].origin === 'next')
  const rest = indices.filter(i => i !== current && (i < current || props.queue[i].origin !== 'next'))
  for (let index = rest.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1))
    ;[rest[index], rest[swap]] = [rest[swap], rest[index]]
  }
  return current >= 0 ? [current, ...priority, ...rest] : [...priority, ...rest]
}

const modeNames = { all: '列表循环', one: '单曲循环', shuffle: '随机播放' }
type PlaybackMode = keyof typeof modeNames
const playbackMode = computed<PlaybackMode>(() =>
  shuffled.value ? 'shuffle' : loopMode.value === 'one' ? 'one' : 'all')
const nextMode = computed<PlaybackMode>(() => {
  if (playbackMode.value === 'all') return 'one'
  if (playbackMode.value === 'one' && props.queue.length > 1) return 'shuffle'
  return 'all'
})
const showMode = ref(false)
let modeTimer: ReturnType<typeof setTimeout> | undefined
const modeButton = computed(() => {
  const hint = `播放模式：${modeNames[playbackMode.value]}，点击切换为${modeNames[nextMode.value]}`
  return {
    'aria-label': hint, title: hint, class: { active: playbackMode.value !== 'all' },
    'data-feedback': showMode.value ? modeNames[playbackMode.value] : undefined,
    onClick: () => chooseMode(nextMode.value),
  }
})

function chooseMode(mode: PlaybackMode) {
  if (mode === 'shuffle' && props.queue.length < 2) return
  shuffled.value = mode === 'shuffle'
  shuffleOrder.value = shuffled.value ? createShuffleOrder() : []
  loopMode.value = mode === 'shuffle' ? 'off' : mode
  showMode.value = true
  clearTimeout(modeTimer)
  modeTimer = setTimeout(() => { showMode.value = false }, 1500)
}

const order = computed(() => shuffled.value ? shuffleOrder.value : props.queue.map((_, index) => index))
const queuePosition = computed(() => order.value.indexOf(queueIndex.value))

// Commit a new round only after the requested song actually replaces the old one.
const playedIds = ref<string[]>(props.song.resume?.modes.back ?? [])
const forwardIds = ref<string[]>(props.song.resume?.modes.forward ?? [])
let goingBack = ''
watch(shuffled, () => { playedIds.value = []; forwardIds.value = []; goingBack = '' })
const round = computed(() => {
  const rest = createShuffleOrder().filter(i => i !== queueIndex.value && !props.queue[i].failed)
  if (rest.length && !props.queue[queueIndex.value]?.failed) rest.splice(1 + Math.floor(Math.random() * rest.length), 0, queueIndex.value)
  return rest
})
const boundary = computed(() => shuffled.value && queuePosition.value >= 0 &&
  !order.value.slice(queuePosition.value + 1).some(i => !props.queue[i]?.failed))
watch(() => String(props.song.id), (id, old) => {
  if (!shuffled.value) return
  if (goingBack === id && playedIds.value.includes(id)) {
    playedIds.value.splice(playedIds.value.lastIndexOf(id))
    forwardIds.value = [...forwardIds.value.slice(-199), old]
  } else {
    if (props.queue.some(t => String(t.id) === old && !t.failed)) playedIds.value = [...playedIds.value.slice(-199), old]
    if (forwardIds.value.includes(id)) forwardIds.value.splice(forwardIds.value.lastIndexOf(id))
    else forwardIds.value = []
  }
  goingBack = ''
})

// Keep the preview stable until the track changes, including direct clicks on the marked next row.
watch(() => {
  const tracks = boundary.value ? round.value.map(i => props.queue[i]) : []
  return { current:String(props.song.id), tracks }
}, ({ current }, old) => {
  if (shuffled.value && old.current !== current && String(old.tracks[0]?.id) === current)
    shuffleOrder.value = reconcileOrder(props.queue, old.tracks)
})
function adjacent(offset: -1 | 1) {
  const count = order.value.length
  if (count < 2 || queuePosition.value < 0) return
  if (shuffled.value && offset < 0 && !pending.value) {
    const last = [...playedIds.value].reverse().find(id => props.queue.some(t => String(t.id) === id && !t.failed && id !== String(props.song.id)))
    if (last) return props.queue.find(t => String(t.id) === last)
  }
  if (shuffled.value && offset > 0 && !pending.value && forwardIds.value.length) {
    const priority = props.queue[order.value[queuePosition.value + 1]]
    if (priority?.origin === 'next' && !priority.failed) return priority
    const ids = new Map(props.queue.filter(t => !t.failed && String(t.id) !== String(props.song.id)).map(t => [String(t.id),t]))
    const forward = [...forwardIds.value].reverse().find(id => ids.has(id))
    if (forward) return ids.get(forward)
  }
  const waiting = pending.value ? order.value.findIndex(i => props.queue[i] === pending.value) : -1
  const start = waiting < 0 ? queuePosition.value : waiting
  for (let step = 1; step < count; step++) {
    const pos = start + step * offset
    const index = loopMode.value === 'all' ? (pos + count) % count : pos
    const track = props.queue[order.value[index]]
    if (!track) return offset > 0 && boundary.value ? props.queue[round.value[0]] : undefined
    if (!track.failed) return track
  }
  if (offset > 0 && boundary.value) return props.queue[round.value[0]]
}

const previousTrack = computed(() => adjacent(-1))
const nextTrack = computed(() => adjacent(1))

// Browsers may fire pause and a final timeupdate before ended consumes the slot.
const nearEnd = computed(() => (playing.value || audio.value?.ended) && !buffering.value && duration.value > 0
  && duration.value - currentTime.value <= 18 && loopMode.value !== 'one' ? nextTrack.value : undefined)
watch([nearEnd, () => props.preferred], ([track]) => emit('prepare', track), { flush: 'post' })
watch([playing, queuePosition, () => props.queue.length, () => props.queueSource, loopMode], () => {
  if (playing.value && queuePosition.value >= 0 && order.value.length - queuePosition.value <= 4 && loopMode.value !== 'one') emit('extend')
}, { flush: 'post' })

function selectAdjacent(offset: -1 | 1, autoplay = playing.value) {
  const track = offset === -1 ? previousTrack.value : nextTrack.value
  if (!track) return
  requestedStep = { id: String(track.id), offset }
  goingBack = offset < 0 ? String(track.id) : ''
  emit('selectTrack', track, autoplay)
}

function onEnded() {
  stopLyricTicker()
  playing.value = false
  if (props.pendingId != null) return
  if (loopMode.value === 'one' || (loopMode.value === 'all' && order.value.length === 1 && queuePosition.value === 0 && !props.stopAfterTrack)) {
    seekTo(0)
    void playAudio()
    return
  }
  selectAdjacent(1, true)
}

function resetAudio(element: HTMLAudioElement | null) {
  stopRamp()
  if (!element) return
  element.pause()
  element.removeAttribute('src')
  try { element.load() } catch { /* Some embedded media implementations omit load(). */ }
}

const qualityHint=ref('')
watch(()=>props.stageNotice,(notice,_,cleanup)=>{
  qualityHint.value=notice || ''
  if(!notice || notice.startsWith('正在')) return
  const timer=setTimeout(()=>qualityHint.value='',3000)
  cleanup(()=>clearTimeout(timer))
},{immediate:true})
const feedback = ref('')
const level = ref<number>()
let feedbackTimer: ReturnType<typeof setTimeout>
function flash(label:string, volume?:number) {
  feedback.value = label
  level.value = volume
  clearTimeout(feedbackTimer)
  feedbackTimer = setTimeout(() => { feedback.value = '' }, 800)
}
function flashVolume() {
  flash(sound.audible ? '音量 ' + Math.round(sound.audible * 100) + '%' : '已静音', sound.audible)
}
function jump(step:number) {
  const from = currentTime.value
  seekTo(from + step)
  const delta = Math.round((currentTime.value - from) * 10) / 10
  flash((delta > 0 ? '+' : '') + delta + ' 秒　' + formatTime(currentTime.value))
}
function keyboardMode(mode:PlaybackMode) {
  if (mode === 'shuffle' && props.queue.length < 2) return flash('队列只有一首歌')
  chooseMode(mode)
  showMode.value = false
  flash(modeLabel.value)
}
onBeforeUnmount(() => clearTimeout(feedbackTimer))

function onKeyboard(event: KeyboardEvent) {
  if (document.querySelector('dialog.cover-viewer[open]')) return
  if (!immersive.value && (props.background || document.querySelector('dialog[open]'))) return
  if (event.isComposing || (event.repeat && !event.key.startsWith('Arrow'))) return
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return
  const target = event.target
  if (target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable="true"]')) return
  if (event.key === 'Escape' && (menu.value || helpOpen.value)) {
    event.preventDefault()
    menu.value = helpOpen.value = false
    return
  }
  if (helpOpen.value && event.key !== '?') return
  if (event.key.toLowerCase() === 'q') { showQueue(); return }
  if (drawerOpen.value || (target instanceof Element && target.closest('.listen-queue,.queue-panel'))) return
  if (event.key === ' ' && target instanceof HTMLElement && target.closest('button')) return
  switch (event.key) {
    case 'ArrowUp':
    case 'ArrowDown':
      event.preventDefault()
      volumeStep(event.key === 'ArrowUp' ? .05 : -.05)
      flashVolume()
      break
    case 'm': case 'M': sound.toggle(); flashVolume(); break
    case 'h': case 'H': togglePure(); break
    case 'f': case 'F': void fullscreen(); break
    case 'i': case 'I': immersive.value ? leaveStage() : enterStage(); break
    case '?': helpOpen.value = !helpOpen.value; break
    case ' ':
      event.preventDefault()
      togglePlayback()
      break
    case 'ArrowRight':
      event.preventDefault()
      if (event.shiftKey) selectAdjacent(1)
      else jump(5)
      break
    case 'ArrowLeft':
      event.preventDefault()
      if (event.shiftKey) selectAdjacent(-1)
      else jump(-5)
      break
    case 's':
    case 'S':
      keyboardMode(shuffled.value ? 'all' : 'shuffle')
      break
    case 'l':
    case 'L':
      keyboardMode(loopMode.value === 'all' ? 'one' : 'all')
      break
  }
}

watch([() => String(props.song.id), () => props.song.url, () => props.song.playbackRecovery], ([id, url, recovery], [previousId, previousUrl, previousRecovery]) => {
  directPlayback.value = false
  const preserve = props.preservePlaybackOnSourceChange && id === previousId && previousUrl && url
  pendingPlayback = recovery && recovery !== previousRecovery && id === previousId
    ? { position: recovery.position, playing: !recovery.paused }
    : preserve
    ? pendingPlayback ?? { position: audio.value?.currentTime ?? currentTime.value, playing: playing.value }
    : null
  stopLyricTicker()
  resetAudio(audio.value)
  playing.value = pendingPlayback?.playing ?? false
  loading.value = playing.value
  playbackError.value = null
  if (!pendingPlayback) {
    currentTime.value = 0
    duration.value = 0
    autoplayAttemptedFor = ''
    emit('timeUpdate', 0)
  }
  if (id !== previousId) {
    registerMediaSession()
  }
}, { flush: 'sync' })

watch(() => props.smtc, registerMediaSession, { flush: 'sync' })
let planned: Track[] | undefined
function setOrder(list: Track[], enabled: boolean) {
  if (enabled) loopMode.value = 'off'
  else if (shuffled.value) loopMode.value = 'all'
  planned = list
  shuffled.value = enabled
}
watch(() => props.queue, (base, old) => {
  const visible = planned ?? shuffleOrder.value.map(i => old[i]).filter(Boolean)
  const editing = !!planned
  planned = undefined
  if (base.length < 2) stopShuffle()
  const indices = reconcileOrder(base, visible)
  if (shuffled.value && !editing && base.length > old.length) {
    const known = new Set(old.map(t => String(t.id)))
    const fresh = indices.filter(i => !known.has(String(base[i].id)) && base[i].origin === 'smart')
    for (const i of fresh) {
      indices.splice(indices.indexOf(i),1)
      let after = indices.indexOf(queueIndex.value) + 1
      while (base[indices[after]]?.origin === 'next') after++
      indices.splice(after + Math.floor(Math.random() * (indices.length - after + 1)),0,i)
    }
  }
  shuffleOrder.value = shuffled.value ? indices : []
})
watch(() => ({ id: String(props.song.id), url: props.song.url, shouldAutoplay: props.autoplay }), ({ id, url, shouldAutoplay }) => {
  if (!shouldAutoplay || !url || autoplayAttemptedFor === id) return
  autoplayAttemptedFor = id
  void nextTick(async () => {
    if (!props.autoplay || !props.song.url || String(props.song.id) !== id) return
    await playAudio()
    if (String(props.song.id) === id) emit('autoplayHandled')
  })
}, { flush: 'post', immediate: true })

onMounted(() => document.addEventListener('keydown', onKeyboard))
onBeforeUnmount(() => {
  clearTimeout(modeTimer)
  stopLyricTicker()
  document.removeEventListener('keydown', onKeyboard)
  resetAudio(audio.value)
  clearMediaSession()
})

watch(() => props.minimized && !immersive.value, mini => {
  if (mini) stopLyricTicker()
  else if (playing.value) startLyricTicker()
})
watch(playing, value => emit('playing', value))
const orderedTracks = computed(() => order.value.map(i => props.queue[i]))
function stopShuffle() {
  if (!shuffled.value) return
  shuffled.value = false
  shuffleOrder.value = []
  loopMode.value = 'all'
}
function snapshot() {
  return { position: currentTime.value, duration: duration.value, loop: loopMode.value,
    back: [...playedIds.value], forward: [...forwardIds.value],
    shuffle: shuffled.value ? [...shuffleOrder.value] : [] }
}
const modeLabel = computed(() => modeNames[playbackMode.value])
function reveal(id:string) {
  if (immersive.value) void drawer.value?.reveal(id)
  else if (props.minimized) {
    folded.value = false
    nextTick(() => miniQueue.value?.reveal(id))
  } else if (phone.value) void phoneQueue.value?.reveal(id)
  else return false
  return true
}
defineExpose({ reveal, nextTrack, modeLabel, setOrder, snapshot, stopShuffle, orderedTracks, seekTo, unsupportedFormat, playing, togglePlayback, pauseAudio })
registerMediaSession()

const miniQualityOpen=ref(false)
watch([phone,()=>props.minimized,()=>props.song.id],()=>{miniQualityOpen.value=false})
const stageMenu=ref(false)
const stageLyrics=ref<InstanceType<typeof LyricPanel>>()
useBack(()=>immersive.value,leaveStage,50)
useBack(()=>menu.value,()=>{ menu.value=false },65)
function stageAction(action:'lyrics'|'zoom'|'switch') {
  stageMenu.value=false
  nextTick(()=>{
    if(action==='lyrics') stageLyrics.value?.openSettings()
    else if(action==='zoom') viewer.value?.open()
    else switchView()
  })
}
const down=ref(0)
// Horizontal paging stays independent of lyric scrolling and the album pull-down.
let pageStart:Touch|undefined
function portraitStage(){ return !window.matchMedia('(orientation:landscape)').matches }
const pageOffset = ref(0)
const lift = ref(0)
const pageFraction = computed(() => Math.min(1,Math.max(0,(stageView.value==='lyrics'?1:0)-pageOffset.value/Math.max(1,window.innerWidth))))
function reduced() { return !motionEnabled() }
function finishPage(el:HTMLElement, change=false) {
  const dx = pageOffset.value
  pageStart = undefined
  pageOffset.value = 0
  if (change) switchView()
  if (!dx || reduced()) return
  const offset = change ? dx - Math.sign(dx)*el.clientWidth : dx
  el.animate?.([{translate:offset+'px 0',opacity:change ? .5 : 1},{translate:'0 0',opacity:1}],{duration:change?230:170,easing:'cubic-bezier(.2,.7,.3,1)'})
}
const stageSwipe={
  touchstart(e:TouchEvent) {
    pageOffset.value=0
    pageStart=phone.value && e.touches.length===1 && portraitStage() ? e.touches[0] : undefined
  },
  touchmove(e:TouchEvent) {
    if(!pageStart) return
    const dx=e.touches[0].clientX-pageStart.clientX
    const dy=e.touches[0].clientY-pageStart.clientY
    if(e.touches.length!==1 || (!pageOffset.value && Math.abs(dy)>8 && Math.abs(dy)>=Math.abs(dx))) return finishPage(e.currentTarget as HTMLElement)
    if(!pageOffset.value && (Math.abs(dx)<8 || Math.abs(dx)<Math.abs(dy)*1.4)) return
    if(e.cancelable) e.preventDefault()
    const forward=stageView.value==='record'?dx<0:dx>0
    pageOffset.value=dx*(forward ? .82 : .13)
  },
  touchend(e:TouchEvent){
    if(!pageStart) return
    if(pageOffset.value && e.cancelable) e.preventDefault()
    finishPage(e.currentTarget as HTMLElement, stageView.value==='record'?pageOffset.value < -45:pageOffset.value > 45)
  },
  touchcancel(e:TouchEvent){ finishPage(e.currentTarget as HTMLElement) }
}
let miniStart:Touch|undefined
function miniBegin(e:TouchEvent){
  miniStart=phone.value && e.touches.length===1 && !(e.target as Element).closest('input') ? e.touches[0] : undefined
}
function miniMove(e:TouchEvent) {
  if (!miniStart || e.touches.length!==1) { lift.value=0; miniStart=undefined; return }
  const dy=miniStart.clientY-e.touches[0].clientY
  const dx=miniStart.clientX-e.touches[0].clientX
  lift.value=dy>Math.abs(dx)*1.5 && !reduced() ? 84 * (1 - Math.exp(-dy/100)) : 0
}
function miniFinish(e:TouchEvent){
  lift.value=0
  if(!miniStart) return
  const dy=miniStart.clientY-e.changedTouches[0].clientY
  const dx=miniStart.clientX-e.changedTouches[0].clientX
  miniStart=undefined
  if(dy>55 && dy>Math.abs(dx)*1.5){
    menu.value=false
    if(e.cancelable) e.preventDefault()
    enterStage()
  }
}
let stageStart:Touch | undefined
const pullStage={
  touchstart(e:TouchEvent) {
    if(!touchStage.value || e.touches.length!==1 || (e.target as Element).closest('button,select')) return
    stageStart=e.touches[0]
  },
  touchmove(e:TouchEvent) {
    if(!stageStart) return
    const t=e.touches[0]
    const dy=t.clientY-stageStart.clientY
    if(e.touches.length!==1 || (!down.value && Math.abs(t.clientX-stageStart.clientX)>Math.abs(dy))) {
      stageStart=undefined
      down.value=0
      return
    }
    if(dy>5 && e.cancelable) e.preventDefault()
    down.value=Math.max(0,dy)
  },
  touchend(e:TouchEvent) {
    if(down.value>8 && e.cancelable) e.preventDefault()
    if(down.value>95) leaveStage()
    down.value=0
    stageStart=undefined
  },
  touchcancel(){ stageStart=undefined;down.value=0 }
}
</script>

<template>
  <div class="audio-player" :style="playerStyle">
    <audio
      :key="String(song.id) + ':' + (song.playbackRecovery?.revision ?? 0) + ':' + anonymousAudio"
      ref="audio"
      :crossorigin="anonymousAudio ? 'anonymous' : undefined"
      :src="song.url || undefined"
      :volume.prop="gain * sound.volume"
      :muted.prop="sound.muted"
      preload="metadata"
      @progress="updateRanges" @loadeddata="updateRanges"
      @loadedmetadata="onLoadedMetadata"
      @durationchange="updateDuration"
      @timeupdate="updateTime"
      @seeked="onSeeked"
      @play="onMediaPlay"
      @pause="onMediaPause"
      @waiting="loading = true"
      @playing="loading = false; emit('audible')"
      @canplay="loading = false"
      @ended="onEnded"
      @error="onError"
    >
      您的浏览器不支持音频播放。
    </audio>

    <Teleport to="body">
      <dialog ref="stage" @dblclick="!touchStage && !($event.target as Element).closest('button,input,label,select,.queue-panel,.lyric-panel') && fullscreen()" @cancel.prevent="!drawerOpen && leaveStage()" class="listening-stage" :style="{ '--ambient': (backdrop !== 'plain' && backdrop !== 'theme') && tint || 'var(--primary-a15)', '--ambient-edge': (backdrop !== 'plain' && backdrop !== 'theme') && secondaryTint || 'var(--primary-a06)' }" aria-label="沉浸播放" @close="exitStage"
        @click="blankTap" :class="{ 'quiet-stage':quietStage, 'touch-stage':touchStage, 'controls-hidden': controlsHidden, 'pure-stage': pure, 'pure-awake': showPureExit, 'drawer-open': drawerOpen, plain: backdrop === 'plain', flowing: backdrop === 'flow', moving: (playing || coasting) && visible }"
        @pointermove="pure ? revealPureExit() : wakeControls()" @pointerdown="holdControls(true)" @pointerup="holdControls(false)"
        @pointercancel="holdControls(false)" @pointerleave="holdControls(false)" @wheel.passive="wakeControls"
        @keydown="wakeControls" @focusin="wakeControls" @focusout="wakeControls">
        <Teleport to="body" :disabled="immersive">
          <Transition name="hint">
            <div v-if="feedback || (phone && !immersive && qualityHint)" class="key-hint" :class="{theater:immersive}" role="status">
              {{ feedback || qualityHint }}
              <span v-if="level !== undefined"><i :style="{transform:'scaleX(' + level + ')'}"/></span>
            </div>
          </Transition>
        </Teleport>
        <template v-if="immersive">
          <Transition name="art-fade">
            <img :key="artwork" v-if="artwork && (!backdrop || backdrop === 'cover' || backdrop === 'flow')" class="stage-blur" @load="sampleCover" :src="artwork" alt="" referrerpolicy="no-referrer" />
          </Transition>
          <button v-if="pure" class="pure-exit" @click="togglePure" title="退出纯净模式（H）">
            <EyeInvisibleOutlined /> 退出纯净模式
          </button>
          <div v-if="pure" class="pure-progress" aria-hidden="true"><i :style="{transform:'scaleX('+ (duration ? Math.min(1,currentTime/duration) : 0) +')'}"/></div>
          <CoverViewer v-if="originalCover" ref="viewer" class="cover-viewer" :name="song.name" :src="originalCover" :preview="artwork"/>
          <MobileSheet v-if="touchStage && stageMenu" title="播放选项" @close="stageMenu=false">
            <p v-if="qualityHint" role="status">{{qualityHint}}</p>
            <label class="sheet-quality">播放音质
              <select :value="song.level" :disabled="refreshing || !song.url" @change="changeStageQuality">
                <option v-for="option in qualityOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
              </select>
            </label>
            <button @click="stageAction('switch')">{{ stageView==='lyrics'?'切到唱片':'展开歌词' }}</button>
            <button @click="stageAction('lyrics')">歌词设置</button>
            <button v-if="originalCover" @click="stageAction('zoom')">查看封面大图</button>
          </MobileSheet>
          <div class="stage-layout" :style="down ? { transform:'translateY('+down+'px) scale('+Math.max(.9,1-down/1600)+')',opacity:Math.max(.4,1-down/400),transition:'none'} : undefined">
            <header class="stage-header" v-on="pullStage">
              <template v-if="touchStage">
                <button class="player-icon" aria-label="退出沉浸播放" @click="leaveStage()"><DownOutlined/></button>
                <strong>正在播放</strong>
                <button class="player-icon" aria-label="播放选项" @click="stageMenu=true">•••</button>
              </template>
              <span v-else><CustomerServiceOutlined /> CloudTune</span>
              <div v-if="!touchStage" class="stage-buttons">
              <button class="player-icon pure-toggle" :aria-pressed="pure" :disabled="!!playbackError" title="纯净模式（H）" aria-label="纯净模式" @click="togglePure"><EyeInvisibleOutlined /></button>
              <button v-if="picture?.available" class="player-icon pip-button" aria-label="画中画" title="画中画" :aria-pressed="picture.active" @click="picture.open()"><ExportOutlined /></button>
              <button class="player-icon" title="快捷键（?）" aria-label="快捷键" @click="helpOpen = !helpOpen"><QuestionCircleOutlined /></button>
              <button v-if="fullscreenAvailable" class="player-icon" :title="full ? '退出全屏（F）' : '全屏（F）'" :aria-label="full ? '退出全屏' : '全屏'" @click="fullscreen"><FullscreenExitOutlined v-if="full"/><FullscreenOutlined v-else/></button>
              <button class="stage-exit" type="button" aria-label="退出沉浸播放" title="退出沉浸播放（Esc）" @click="leaveStage()">
                <FullscreenExitOutlined /> 退出沉浸
              </button>
              </div>
            </header>
            <div class="stage-main" v-on="stageSwipe" :style="pageOffset && !reduced()?{translate:pageOffset+'px 0',opacity:1-Math.min(.5,Math.abs(pageOffset)/550)}:undefined" :class="{'text-view':phone && stageView==='lyrics'}">
              <section class="stage-album">
                <div class="stage-art" :style="exchangeStyle" v-on="pullStage">
                  <Transition name="disc-swap" type="animation">
                    <VinylDisc :key="artworkId" :artwork="artwork" :playing="playing" />
                  </Transition>
                  <Transition name="sleeve-swap" type="animation" @before-leave="retireSleeve">
                    <img :key="artworkId" class="stage-sleeve" role="button" :aria-disabled="!phone && !originalCover" :tabindex="phone || originalCover ? 0 : -1" :aria-label="phone?'切换歌词与唱片':'查看大图'" @click="phone ? switchView() : viewer?.open()" @keydown.enter.prevent="phone ? switchView() : viewer?.open()" @keydown.space.prevent="phone ? switchView() : viewer?.open()" @dblclick.stop :src="artwork" alt="" referrerpolicy="no-referrer" />
                  </Transition>
                  <span v-if="buffering || pending" class="stage-loader" aria-hidden="true"></span>
                </div>
                <div :key="song.id" class="stage-title track-fade">
                  <h2 :title="song.name">{{ song.name }}</h2>
                  <p :title="song.al_name">{{ song.ar_name }}<span v-if="song.al_name"> · {{ song.al_name }}</span></p>
                  <span v-if="trialLabel" class="trial-tag">{{ trialLabel }}</span>
                </div>
              </section>
              <section @click.capture="phone && portraitStage() && stageView==='record' && ($event.target as Element).closest('.lyric-line') && ($event.stopPropagation(),switchView())" class="stage-lyrics" aria-label="同步歌词">
                <LyricPanel ref="stageLyrics" :focus-lyrics="focusLyrics" :default-size="20" :lyric="song.lyric || ''" :translation="song.tlyric" :yrc="song.yrc"
                  :current-time="currentTime" :two-line="lyricTwoLine" :ktv-palette="ktvPalette"
                  :ktv-color="ktvColor" :ktv-end-color="ktvEndColor" @seek="seekTo" />
              </section>
            </div>
            <footer class="stage-footer">
              <button v-if="phone" class="stage-pages" @click="switchView" :aria-label="stageView==='record'?'展开歌词':'切到唱片'">
                <i v-for="n in [0,1]" :key="n" :class="{selected:Math.abs(pageFraction-n)<.5}" :style="{width:(17-11*Math.abs(pageFraction-n))+'px',transition:pageOffset?'none':undefined}"></i>
              </button>
              <p v-if="picture?.error" role="status">浏览器未允许画中画</p>
              <p v-if="fullError" role="status">浏览器未允许全屏</p>
              <p v-if="buffering && !pending" role="status">正在缓冲…</p>
              <p v-if="pending" role="status">{{ playbackError && String(pending.id) === String(song.id) ? '正在重新连接' : '正在解析' }} · {{ pending.name }}</p>
              <p v-if="!pending && (playbackError || !song.url)" role="status">{{ playbackError?.message || '暂无可播放音源' }}
                <button v-if="playbackError && !pending" class="retry-inline" @click="emit('recover',currentTime)">重试</button>
                <button v-if="touchStage && playbackError && !pending && nextTrack" class="retry-inline" @click="selectAdjacent(1)">下一首</button>
              </p>
              <p v-if="qualityHint && !playbackError" role="status">{{ qualityHint }}</p>
              <PlayerProgress :buffered="buffered" :lyric="song.lyric" :yrc="song.yrc" :key="song.url" :seconds="currentTime" :duration="duration" :disabled="!song.url" @seek="seekTo" />
              <div class="stage-controls">
                <label class="stage-quality" :title="qualityInfo">
                  {{ refreshing ? '切换中…' : getQualityName(song.level) || '选择音质' }} <DownOutlined />
                  <select aria-label="沉浸播放音质" :value="song.level" :disabled="refreshing || !song.url" @change="changeStageQuality">
                    <option v-for="option in qualityOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
                  </select>
                </label>
                <div class="stage-transport">
                  <button type="button" class="stage-mode playback-mode" v-bind="modeButton">
                    <Transition name="mode-tap"><PlaybackModeIcon :key="playbackMode" :mode="playbackMode" /></Transition>
                  </button>
                  <button type="button" class="player-icon step-button" aria-label="上一首" :disabled="!previousTrack" @click="selectAdjacent(-1)"><StepBackwardOutlined />
              <TrackPreview v-if="previousTrack" :track="previousTrack" label="上一首"/>
            </button>
                  <button type="button" class="player-icon player-play" v-bind="playButton" @click="togglePlayback">
                    <span class="play-symbol" :class="{ running: playing }" aria-hidden="true"></span>
                  </button>
                  <button type="button" class="player-icon step-button" aria-label="下一首" :disabled="!nextTrack" @click="selectAdjacent(1)"><StepForwardOutlined />
              <TrackPreview v-if="nextTrack" :track="nextTrack" label="下一首"/>
            </button>
                </div>
                <div class="stage-tools">
                  <VolumeControl class="mini-volume" :sound="sound" :disabled="!song.url" />
                  <MiniQueue ref="drawer" drawer :source="queueSource" :queue="queue" :order="order" :song="song" :playing="playing"
                    @visible="drawerOpen = $event" @edit="emit('editQueue',$event)" @toggle="togglePlayback" @select="emit('selectTrack',$event,true)" />
                </div>
              </div>
            </footer>
          </div>
        </template>
      </dialog>
      <Transition name="mini-dock">
      <aside v-if="minimized" ref="bar" @wheel="wheel" @pointerdown="start" @pointermove="move" @pointerup="end" @pointercancel="end"
        @contextmenu="folded && ($event.preventDefault(), menu = !menu)" class="mini-player" :class="{folded, leftDock:position && parseFloat(position.left)<250, lowSpace: position && parseFloat(position.top) < 114, positioned: !!position, paused: !playing}" :style="{ ...position, ...(lift ? {translate:'0 -'+lift+'px',scale:String(1+lift/3500),transition:'none'}:{}), '--mini-tone':tint || 'transparent', '--played': (duration ? Math.min(100, currentTime / duration * 100) : 0) + '%' }" aria-label="迷你播放器">
        <img v-if="artwork && (!backdrop || backdrop === 'cover' || backdrop === 'flow')" class="mini-tint" alt="" :src="artwork" referrerpolicy="no-referrer" />
        <div v-if="folded" class="folded-hint" aria-hidden="true">
          <strong>{{ song.name }}</strong>
          <span>{{ miniCaption || song.ar_name }}</span>
          <small>{{ formatTime(currentTime) }} / {{ formatTime(duration) }}</small>
          <i></i>
        </div>
        <MobileSheet v-if="miniQualityOpen" title="播放音质" @close="miniQualityOpen=false">
          <button v-for="option in qualityOptions" :key="option.value" :aria-pressed="song.level===option.value"
            :disabled="refreshing || !song.url" class="mini-choice" @click="miniQualityOpen=false;emit('stageQuality',option.value)">
            {{ option.label }} {{ song.level===option.value?'✓':'' }}
          </button>
        </MobileSheet>
        <div v-if="menu" class="float-menu" @focusout="!($event.currentTarget as HTMLElement).contains($event.relatedTarget as Node) && !($event.relatedTarget as HTMLElement | null)?.closest?.('.more') && (menu=false)" :class="{ below: position && parseFloat(position.top) < 230 }">
          <button @click="menu=false; emit('expand')">打开歌曲详情</button>
          <button v-if="folded || phone" @click="menu=false; enterStage()">进入沉浸播放</button>
          <button v-if="folded" @click="menu=false; showQueue()">查看播放队列</button>
          <button v-if="phone" :disabled="!previousTrack" @click="menu=false;selectAdjacent(-1)">上一首</button>
          <button v-if="phone && song.url" @click="menu=false;miniQualityOpen=true">音质 · {{getQualityName(song.level)}}</button>
          <button @click="cycleLine">第二行 · {{ miniLine }}</button>
          <button @click="fade = fade === '开' ? '关' : '开'">淡入淡出 · {{ fade }}</button>
          <button v-if="folded" @click="reset">恢复默认位置</button>
          <button aria-label="停止并关闭播放器" @click="emit('close')">停止并关闭</button>
        </div>
        <div class="mini-inner" @touchstart.capture="miniBegin" @touchmove.capture="miniMove" @touchend.capture="miniFinish" @touchcancel.capture="miniStart=undefined; lift=0">
          <span v-if="folded" class="grip" title="拖动播放器 · 滚轮调节音量 · 右键更多"><HolderOutlined /></span>
          <div class="mini-song" v-on="miniTouch" @contextmenu="phone && $event.preventDefault()">
            <span v-if="phone && slide && neighbor" class="peek" aria-hidden="true" :style="{translate:'calc('+(slide<0?'100%':'-100%')+' + '+slide+'px) 0'}">
              <img v-if="neighbor.picUrl" :src="neighbor.picUrl" alt="" referrerpolicy="no-referrer">
              <span><strong>{{ neighbor.name }}</strong><small>{{ neighbor.artists }}</small></span>
            </span>
            <button :style="[exchangeStyle, slide ? {translate:slide+'px 0'} : undefined]" class="mini-cover" :class="{waiting:buffering || pending}" title="进入沉浸播放" aria-label="封面进入沉浸播放" @click="enterStage">
            <FullscreenOutlined class="cover-zoom" />
              <Transition name="mini-swap" type="animation">
                <VinylDisc :key="artworkId" :artwork="artwork" :playing="playing" />
              </Transition>
            </button>
            <span :key="song.id" class="track-fade" :style="slide ? {translate:slide+'px 0'} : undefined">
              <button class="mini-title" aria-label="打开歌曲详情" :title="song.name + ' · 打开歌曲详情'" @mouseenter="measureTitle($event.currentTarget as HTMLElement)" @click="emit('expand')"><strong>{{ song.name }}</strong></button>
              <small v-if="pending">{{String(pending.id)===String(song.id)?'正在重新连接':'正在解析 · '+pending.name}}</small>
              <small v-else-if="buffering">正在缓冲…</small>
              <small v-else-if="playbackError"><button @click="emit('recover',currentTime)">播放失败 · 重试</button></small>
              <small v-else-if="miniCaption" :title="miniCaption" class="caption-line">
                <span :key="miniCaption" :class="{still:!playing || buffering}">{{ miniCaption }}</span>
              </small>
              <small v-else><button title="查看歌手热门歌曲" @click="emit('artist')">{{ song.resume ? '继续播放 · ' : '' }}{{ song.ar_name }}</button>
                <span class="mini-quality" :title="qualityInfo">{{ getQualityName(song.level) }}</span></small>
            </span>
          </div>
          <div class="mini-actions">
            <button type="button" class="player-icon mini-mode playback-mode" v-bind="modeButton">
              <Transition name="mode-tap"><PlaybackModeIcon :key="playbackMode" :mode="playbackMode" /></Transition>
            </button>
            <button type="button" class="player-icon step-button" aria-label="上一首" :disabled="!previousTrack" @click="selectAdjacent(-1)"><StepBackwardOutlined />
              <TrackPreview v-if="previousTrack" :track="previousTrack" label="上一首"/>
            </button>
            <button type="button" class="player-icon player-play" v-bind="playButton" @click="togglePlayback">
              <span class="play-symbol" :class="{ running: playing }" aria-hidden="true"></span>
            </button>
            <button type="button" class="player-icon step-button" aria-label="下一首" :disabled="!nextTrack" @click="selectAdjacent(1)"><StepForwardOutlined />
              <TrackPreview v-if="nextTrack" :track="nextTrack" label="下一首"/>
            </button>
          </div>
          <PlayerProgress :buffered="buffered" :lyric="song.lyric" :yrc="song.yrc" :key="song.url" :seconds="currentTime" :duration="duration" :disabled="!song.url" @seek="seekTo" />
          <div class="mini-tools">
          <VolumeControl class="mini-volume" :sound="sound" :disabled="!song.url" />
          <MiniQueue ref="miniQueue" :source="queueSource" @edit="emit('editQueue', $event)" :queue="queue" :order="order" :song="song" :playing="playing"
            @toggle="togglePlayback" @select="emit('selectTrack', $event, true)" />
          <button class="player-icon stage-open" aria-label="沉浸播放" title="沉浸播放" @click="enterStage"><FullscreenOutlined /></button>
          <button class="player-icon fold" :title="folded ? '展开播放器' : '收起播放器'" :aria-label="folded ? '展开播放器' : '收起播放器'" @click="folded = !folded"><UpOutlined v-if="folded"/><DownOutlined v-else/></button>
          <button class="player-icon more" title="更多操作" aria-label="更多播放操作" :aria-expanded="menu" @click="menu=!menu"><MoreOutlined /></button>
          </div>
        </div>
      </aside>
      </Transition>
    </Teleport>

    <PicturePlayer :colors="playerStyle" ref="picture" :song="song" :playing="playing" :duration="duration" :seconds="currentTime" :mode="playbackMode" :mode-name="modeLabel" :muted="!sound.audible" @mode="chooseMode(nextMode)" @mute="sound.toggle()" :previous="!!previousTrack" :next="!!nextTrack"
      @adjacent="selectAdjacent" @toggle="togglePlayback" @seek="seekTo"/>
    <Teleport v-if="helpOpen" :to="immersive && stage ? stage : 'body'">
      <div class="shortcut-layer" @click.self="helpOpen=false">
        <section><button class="player-icon" aria-label="关闭快捷键" @click="helpOpen=false"><CloseOutlined /></button>
          <h3>播放快捷键</h3>
          <p v-for="(label,key) in {Space:'播放 / 暂停','← →':'快退 / 快进 5 秒','Shift + ← →':'上一首 / 下一首','↑ ↓':'调节音量',M:'静音',Q:'播放队列','Ctrl / ⌘ + F':'在队列内搜索','↑ ↓ / Enter':'队列选歌 / 播放',I:'沉浸播放',H:'纯净模式（沉浸页）',F:'全屏',S:'随机播放',L:'循环模式','?':'快捷键',Esc:'关闭当前浮层'}" :key="key"><kbd>{{ key }}</kbd>{{ label }}</p>
        </section>
      </div>
    </Teleport>
    <div class="player-top">
      <div class="record-stage" :style="exchangeStyle">
        <button type="button" class="art-control" :title="playTitle" :disabled="playButton.disabled" @click="togglePlayback">
          <span class="play-symbol" :class="{ running: playing }" aria-hidden="true"></span>
        </button>
        <Transition name="disc-swap" type="animation">
          <VinylDisc :key="artworkId" :artwork="artwork" :playing="playing" />
        </Transition>
        <Transition name="sleeve-swap" type="animation" @before-leave="retireSleeve">
          <img :key="artworkId" ref="sleeve" class="detail-sleeve" :src="artwork"
            :alt="(song.name || '歌曲') + ' 封面'" referrerpolicy="no-referrer" />
        </Transition>
      </div>
      <div class="player-identity">
        <div class="player-kicker"><span>{{ pending ? '解析中' : buffering ? '正在缓冲' : playing ? '正在播放' : playbackError ? '播放失败' : currentTime ? '已暂停' : '待播放' }}</span><span class="player-live-dot" :class="{ active: playing }" />
          <button type="button" class="stage-open" aria-label="沉浸播放" title="沉浸播放" @click="enterStage"><FullscreenOutlined /><span>沉浸播放</span></button>
          <div v-if="phone" class="extras" @focusout="!($event.currentTarget as HTMLElement).contains($event.relatedTarget as Node) && (extras=false)" @keydown.esc="extras=false">
            <button class="player-icon" aria-label="播放设置" :aria-expanded="extras" @click="extras=!extras"><MoreOutlined/></button>
            <div v-if="extras" class="extra-panel">
              <VolumeControl :sound="sound" :disabled="!song.url" />
              <button :disabled="!song.url || unsupportedFormat" @click="replay(); extras=false">从头重播</button>
            </div>
          </div></div>
        <h2 :key="song.id" class="track-fade" :title="song.name">{{ song.name || '未知歌曲' }}</h2>
        <p :key="String(song.id) + '-artist'" class="track-fade" :title="song.ar_name"><button v-if="song.ar_name" class="artist-link" title="查看歌手热门歌曲" @click="emit('artist')">{{ song.ar_name }}</button><span v-else>未知歌手</span><span v-if="song.al_name"> · {{ song.al_name }}</span></p>
        <div class="player-tags">
          <span v-if="pending" class="quality-tag" role="status">解析中 · {{ pending.name }}</span>
          <span v-if="song.url" class="quality-tag" :title="qualityInfo">{{ getQualityName(song.level) || '音质未知' }}{{ song.type ? ' · ' + song.type.toUpperCase() : '' }}</span>
          <span v-if="trialLabel" class="trial-tag">{{ trialLabel }}</span>
        </div>
        <div ref="visualizer" class="player-visualizer" :class="{ active: spectrumActive }" :data-state="playing ? 'playing' : 'paused'" aria-hidden="true">
          <i
            v-for="(height, index) in [7, 12, 9, 17, 11, 20, 13, 8, 16, 10, 19, 12, 7, 15, 10, 18, 12, 8]"
            :key="index"
            class="visualizer-bar"
            :style="{
              '--bar-index': index,
              '--bar-height': `${height}px`,
              '--bar-duration': `${0.58 + (index % 5) * 0.09}s`,
              '--bar-delay': `${index * -47}ms`,
            }"
          />
        </div>
      </div>
    </div>

    <PlayerProgress :buffered="buffered" :lyric="song.lyric" :yrc="song.yrc" :key="song.url" :seconds="currentTime" :duration="duration" :disabled="!song.url" @seek="seekTo" />

    <div class="player-actions" aria-label="播放控制">
      <button type="button" class="player-icon step-button" aria-label="上一首" :disabled="!previousTrack" @click="selectAdjacent(-1)"><StepBackwardOutlined />
              <TrackPreview v-if="previousTrack" :track="previousTrack" label="上一首"/>
            </button>
      <button type="button" class="player-icon player-play" v-bind="playButton" @click="togglePlayback">
        <span class="play-symbol" :class="{ running: playing }" aria-hidden="true"></span>
      </button>
      <button type="button" class="player-icon step-button" aria-label="下一首" :disabled="!nextTrack" @click="selectAdjacent(1)"><StepForwardOutlined />
              <TrackPreview v-if="nextTrack" :track="nextTrack" label="下一首"/>
            </button>
      <MiniQueue v-if="phone && queue.length && !minimized" ref="phoneQueue" :source="queueSource" :queue="queue" :order="order" :song="song" :playing="playing"
        @edit="emit('editQueue',$event)" @toggle="togglePlayback" @select="emit('selectTrack',$event,true)" />
      <div class="playback-options">
      <button type="button" class="player-icon player-option playback-mode" v-bind="modeButton">
        <Transition name="mode-tap"><PlaybackModeIcon :key="playbackMode" :mode="playbackMode" /></Transition>
        <span>{{ modeNames[playbackMode] }}</span>
      </button>
      <button type="button" class="player-icon player-option" aria-label="重播" title="从头重播" :disabled="!song.url || unsupportedFormat" @click="replay">
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M3 4v6h6M3.5 10A8.6 8.6 0 1 1 4 17" />
          <path d="m10 9 5 3.5-5 3.5z" fill="currentColor" stroke="none" />
        </svg>
        <span>重播</span>
      </button>
      <VolumeControl class="player-volume" :sound="sound" :disabled="!song.url" />
      </div>
    </div>

    <div v-if="playbackError" class="player-status player-error" :class="{ 'player-format-warning': unsupportedFormat }" role="alert">
      <ExclamationCircleOutlined class="player-error-icon" aria-hidden="true" />
      <span class="player-error-copy">{{ playbackError.message }}</span>
      <button v-if="phone && nextTrack && !pending" class="player-retry" @click="selectAdjacent(1)">下一首</button>
      <button v-if="unsupportedFormat" type="button" class="player-retry" :disabled="refreshing" @click="emit('switchQuality')">切换到标准音质</button>
      <button v-else-if="playbackError.refreshSource" type="button" class="player-retry" :disabled="refreshing" @click="emit('recover', currentTime)">
        <ReloadOutlined aria-hidden="true" />{{ refreshing ? '正在获取音源…' : '重新获取并续播' }}
      </button>
      <button v-else type="button" class="player-retry" aria-label="重试播放" @click="playAudio">
        <ReloadOutlined aria-hidden="true" />
        <span>重试</span>
      </button>
    </div>
    <p v-else-if="!song.url" class="player-status" role="status">网易云当前未返回可播放音源，请检查 Cookie 配置或歌曲权限。</p>
  </div>
</template>

<style scoped>
.audio-player {  display: grid; gap: 14px; width: 100%; min-width: 0; container-type: inline-size; }
.audio-player audio { display: none; }
.player-top { display: grid; grid-template-columns: 132px minmax(0, 1fr); align-items: center; gap: 20px; min-width: 0; }
.record-stage { position:relative; width:100%; aspect-ratio:1.36; }
.detail-sleeve { position:absolute; left:0; height:100%; aspect-ratio:1; object-fit:cover; border-radius:7px; box-shadow:0 9px 20px -5px #0005,3px 0 6px #0003; }
.player-identity { min-width: 0; }
.player-kicker { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; color: var(--text-3, #98a1b0); font-size: 10px; font-weight: 750; letter-spacing: .12em; }
.player-live-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--text-3, #98a1b0); }
.player-live-dot.active { background: var(--primary); box-shadow: 0 0 10px color-mix(in srgb, var(--primary) 70%, transparent); }
.player-identity h2 { overflow: hidden; margin: 0 0 5px; color: var(--text-strong, #f4f6fb); font-size: 19px; font-weight: 700; text-overflow: ellipsis; white-space: nowrap; }
.player-identity p { overflow: hidden; margin: 0; color: var(--text-2, #a7afbd); font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.player-tags { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 9px; }
.quality-tag, .trial-tag { padding: 3px 7px; border: 1px solid color-mix(in srgb, var(--primary) 38%, transparent); border-radius: 5px; color: var(--primary); background: color-mix(in srgb, var(--primary) 9%, transparent); font-size: 10px; line-height: 1.3; }
.quality-tag { color: color-mix(in srgb, var(--primary) 48%, var(--text-strong)); }
.trial-tag { border-color: color-mix(in srgb, var(--warn) 45%, transparent); color: var(--warn); background: color-mix(in srgb, var(--warn) 10%, transparent); }
.player-visualizer { position: relative; display: flex; width: 132px; max-width: 100%; height: 26px; align-items: end; gap: 3px; margin-top: 10px; opacity: .45; }
.player-visualizer::after { position: absolute; right: 0; bottom: 0; left: 0; height: 1px; background: color-mix(in srgb, var(--wave-start) 20%, transparent); content: ''; }
.visualizer-bar { z-index: 1; display: block; width: 4px; height: var(--bar-height); transform: scaleY(.38); transform-origin: bottom; border-radius: 4px 4px 2px 2px; background: color-mix(in srgb, var(--wave-end) calc(var(--bar-index) * 100% / 17), var(--wave-start)); box-shadow: 0 0 7px color-mix(in srgb, var(--wave-start) 30%, transparent); }
.player-visualizer.active { opacity: 1; }
.player-visualizer:is([data-live],[data-warming]) .visualizer-bar,
.player-visualizer:not(.active) .visualizer-bar { height:100%; transform:scaleY(var(--level,.055)); }
.player-visualizer { transition:opacity .2s; }
.player-visualizer:not(.active) .visualizer-bar { transition:transform .24s var(--glide); }
.player-visualizer.active:not([data-live],[data-warming]) .visualizer-bar { animation: equalizer-wave var(--bar-duration) ease-in-out infinite alternate; animation-delay: var(--bar-delay); }
.player-play[aria-busy=true]::after {
  content: ''; position: absolute; inset: 3px; border-radius: 50%; pointer-events: none;
  border: 2px solid transparent; border-top-color: currentColor; border-right-color: currentColor;
  animation: record-spin .85s linear infinite !important;
}
.player-actions { display: grid; grid-template-columns: 44px 44px 34px 38px 34px minmax(76px, 1fr); align-items: center; gap: 5px; min-width: 0; }
.player-icon { position: relative; display: grid; width: 34px; height: 34px; flex: none; place-items: center; padding: 0; border: 1px solid transparent; border-radius: 50%; color: var(--text-2, #a7afbd); background: transparent; cursor: pointer; }
.player-icon:hover:not(:disabled) { border-color: color-mix(in srgb, var(--primary) 30%, transparent); color: var(--primary); background: color-mix(in srgb, var(--primary) 10%, transparent); }
.player-icon:disabled { cursor: not-allowed; opacity: .42; }
.player-icon.player-play { --play-button-fill: var(--primary-button); width: 38px; height: 38px; border-color: var(--play-button-fill); color: var(--ink-on-fill); background: var(--play-button-fill); box-shadow: 0 5px 16px color-mix(in srgb, var(--primary) 25%, transparent); }
.player-icon.player-play:hover:not(:disabled) { color: var(--ink-on-fill); background: var(--play-button-fill); filter: brightness(1.12); }
.player-icon :deep(.anticon) { font-size: 14px; }
.player-icon.player-option {
  width: 100%;
  height: 46px;
  align-content: center;
  gap: 3px;
  border-radius: 10px;
  font-size: 10px;
  font-weight: 600;
  line-height: 1.2;
  white-space: nowrap;
}
.player-option svg { width: 18px; height: 18px; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.player-icon.player-option:hover:not(:disabled) { color: var(--text-strong); background: var(--surface-muted); border-color: var(--border-2); }
.player-icon.player-option:disabled { opacity: .58; }
.player-option:focus-visible { outline-offset: 1px; }
.player-volume { display: flex; width: 100%; min-width: 0; max-width: 220px; align-items: center; justify-self: end; gap: 9px; padding: 5px 13px 5px 6px; border: 1px solid var(--border-2); border-radius: 999px; background: var(--surface-raised); }
.player-status { margin: -3px 0 0; color: var(--text-3, #98a1b0); font-size: 11px; line-height: 1.5; }
.player-error { display: grid; grid-template-columns: 16px minmax(0, 1fr) auto; align-items: center; gap: 8px; padding: 10px 11px; border: 1px solid color-mix(in srgb, var(--danger, #c7473c) 26%, transparent); border-radius: 7px; color: var(--danger, #c7473c); background: color-mix(in srgb, var(--danger, #c7473c) 9%, transparent); }
.player-error-icon { font-size: 14px; }
.player-format-warning {
  grid-template-columns: 16px minmax(0, 1fr);
  border-color: color-mix(in srgb, var(--warn) 33%, transparent);
  color: var(--text-strong);
  background: color-mix(in srgb, var(--warn) 8%, transparent);
}
.player-format-warning .player-error-icon { color: var(--warn); }
.player-error-copy { min-width: 0; line-height: 1.55; }
.player-retry { display: inline-flex; min-height: 30px; align-items: center; justify-content: center; gap: 5px; padding: 0 9px; border: 1px solid color-mix(in srgb, var(--danger, #c7473c) 28%, transparent); border-radius: 5px; color: var(--danger, #c7473c); background: var(--surface-raised, #fff); cursor: pointer; font: inherit; white-space: nowrap; }
.player-retry:hover { border-color: var(--danger, #c7473c); background: color-mix(in srgb, var(--danger, #c7473c) 7%, var(--surface-raised, #fff)); }
.player-retry:focus-visible { outline-color: var(--danger, #c7473c); }
@keyframes record-spin { to { transform: rotate(360deg); } }
@keyframes equalizer-wave { from { transform: scaleY(.24); opacity: .62; } to { transform: scaleY(1); opacity: 1; } }
@media (max-width: 560px) {
  .player-top { grid-template-columns: 96px minmax(0, 1fr); gap: 12px; }
  .player-identity h2 { font-size: 16px; }
  .player-visualizer { margin-top: 7px; }
}
@container (max-width: 360px) {
  .player-actions { grid-template-columns: 44px 44px 34px 38px 34px; justify-content: space-between; gap: 2px; }
  .player-volume { grid-column: 1 / -1; justify-self: center; }
}
@media (max-width: 420px) {
  .player-error { grid-template-columns: 16px minmax(0, 1fr); align-items: start; }
  .player-retry { grid-column: 2; justify-self: start; }
}
@media (prefers-reduced-motion: reduce) {
  .player-visualizer.active:not([data-live],[data-warming]) .visualizer-bar {
    animation-name: equalizer-wave !important;
    animation-duration: 1.2s !important;
    animation-iteration-count: infinite !important;
  }
}

@media (min-width: 801px) {
  .audio-player { gap: 21px; }
  .player-top { grid-template-columns: clamp(152px, 38cqw, 242px) minmax(0, 1fr); gap: 24px; }
  .player-identity h2 { font-size: clamp(20px, 4.6cqw, 26px); }
  .player-identity p { font-size: 14px; }
  .player-actions {
    grid-template-columns: 38px minmax(38px, 1fr) 36px 50px 36px minmax(124px, 1fr);
    gap: 0;
  }
  .playback-options > [aria-label="重播"] { justify-self:start; }
  .player-actions > .player-play { width: 50px; height: 50px; }
  .player-actions > .player-icon :deep(.anticon) { font-size: 18px; }
  .player-actions .player-volume { max-width: 214px; }
  @container (min-width: 380px) {
    .player-actions { grid-template-columns: 40px 1fr 42px 52px 42px calc(50% - 68px); justify-items: center; }
    .player-actions > .player-play { width: 52px; height: 52px; }
  }
  @container (max-width: 379px) {
    .player-actions { grid-template-columns: 36px 36px 34px 50px 34px; justify-content: space-between; row-gap: 10px; }
    .player-actions .player-volume { grid-column: 1 / -1; justify-self: center; }
  }
}
.playback-options { display: contents; }
.player-actions > .player-icon { order: 1; }
.player-volume { order: 2; }
@media (max-width: 800px) {
  .player-actions { display: grid; grid-template-columns: 1fr 60px 1fr; justify-items: center; gap: 6px 18px; }
  .player-actions > .player-icon { order: 0; width: 48px; height: 48px; color: var(--text-strong); }
  .player-actions > .player-icon:first-child { justify-self: end; }
  .player-actions > .player-icon:nth-child(3) { justify-self: start; }
  .player-actions > .player-play { width: 60px; height: 60px; color: var(--ink-on-fill); }
  .player-actions > .player-icon :deep(.anticon) { font-size: 22px; }
  .playback-options { display: none; }
  .playback-options .player-volume { grid-column: 1 / -1; justify-self: center; }
}

.mini-player {
  position: fixed; z-index: 30; inset: auto 0 0; padding-bottom: env(safe-area-inset-bottom);
  border-top: 1px solid var(--border); background: var(--surface-raised);
  box-shadow: 0 -6px 28px rgb(0 0 0 / 9%); color: var(--text);
}
.mini-player { isolation:isolate; }
.mini-tint { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; filter:blur(32px); clip-path:inset(0); opacity:.12; pointer-events:none; z-index:-1; }
.mini-inner {
  display: grid; grid-template-columns: minmax(150px, 1fr) auto minmax(140px, 2fr) 110px repeat(3, auto);
  width: min(1120px, 96%); height: 68px; margin: auto; gap: clamp(12px, 2vw, 32px); align-items: center;
}
.mini-song, .mini-actions, .mini-volume { display: flex; align-items: center; min-width: 0; }
.mini-song { gap: 12px; padding: 0; border: 0; background: transparent; color: var(--text-strong); cursor: pointer; text-align: left; }
.mini-song:hover { color: var(--primary); }
.mini-song .record { --label-size:70%; --label-edge:50%; flex: none; width: 46px; height: 46px; box-shadow: 0 3px 10px #0002; }
.mini-song span { min-width: 0; }
.mini-song strong, .mini-song small { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 14px; }
.mini-song small { color: var(--text-2); font-size: 12px; margin-top: 3px; }
.mini-actions { position:relative; gap:5px; }
.mini-actions .player-icon :deep(.anticon) { font-size: 18px; }
@media (max-width: 800px) {
  .mini-inner { grid-template-columns: minmax(0, 1fr) repeat(4, auto); gap: 2px; height: 64px; }
  .mini-volume { display: none; }

  .mini-song { gap: 8px; }
  .mini-song .record { width: 40px; height: 40px; }
  .mini-actions { gap: 0; }
}
@media (max-width: 360px) {
  .mini-song .record { display: none; }
}

.player-kicker .stage-open, .stage-exit, .stage-mode {
  display: inline-flex; align-items: center; justify-content: center; gap: 7px;
  border: 1px solid var(--border); border-radius: 24px; color: var(--text-2);
  padding: 6px 12px; background: transparent; font-size: 12px; font-weight: 500; cursor: pointer;
}
.player-kicker .stage-open { margin-left: auto; white-space: nowrap; }
.player-kicker .stage-open:hover, .stage-exit:hover, .stage-mode:hover:enabled {
  color: var(--primary); background: var(--primary-a10);
}
@container (max-width: 440px) {
  .player-kicker .stage-open { padding: 7px; }
  .player-kicker .stage-open > span:last-child { display: none; }
}
:global(html:has(.listening-stage[open])) { overflow: hidden; }
.listening-stage {
  width: 100%; height: 100dvh; max-width: none; max-height: none;
  padding: 0; margin: 0; border: 0; background: var(--bg); color: var(--text);
  isolation: isolate; overscroll-behavior: contain;
}
.stage-blur {
  position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover;
  opacity: .17; filter:blur(86px) saturate(1.35) contrast(.82); z-index: -2;
}
.listening-stage::before {
  content: ''; position: absolute; inset: 0; z-index: -1;
  background: radial-gradient(ellipse at 82% 60%, var(--ambient-edge), transparent 52%),
    radial-gradient(ellipse at 22% 39%, var(--ambient), transparent 55%),
    linear-gradient(105deg, transparent 16%, color-mix(in srgb, var(--bg) 85%, transparent) 78%);
}
.stage-layout {
  width: min(90%, 1240px); height: 100%; margin: auto; display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto; gap: clamp(12px, 3vh, 36px);
  padding: max(20px, env(safe-area-inset-top)) 0 max(3vh, env(safe-area-inset-bottom));
}
.stage-header, .stage-header > span, .stage-transport { display: flex; align-items: center; }
.stage-header { justify-content: space-between; }
.stage-header > span { gap: 10px; font-size: 16px; font-weight: 700; color: var(--text-strong); }
.stage-header :deep(.anticon) { font-size: 18px; color: var(--primary); }
.stage-exit { font-size: 14px; padding: 8px 16px; }
.stage-main { display: grid; grid-template-columns: 45% 50%; gap: 5%; min-height: 0; grid-template-rows: 100%; }
.stage-album { display: grid; align-content: center; justify-items: center; gap: clamp(20px, 4vh, 44px); text-align: center; }
.stage-art { position: relative; height: min(36dvh, 27vw, 390px); aspect-ratio: 1.36; }
:is(.stage-art,.record-stage):not(:has(.stage-sleeve,.detail-sleeve)) .record { right:50%; translate:50% 0; }
:is(.stage-art,.record-stage) .record { position: absolute; right: 0; top: 2%; width: auto; height: 96%; aspect-ratio: 1; }
:is(.stage-art,.record-stage):has(.stage-sleeve,.detail-sleeve) .record {
  transition: translate .52s cubic-bezier(.2,.68,.26,1), box-shadow .45s ease;
}
:is(.stage-art,.record-stage):has(.stage-sleeve,.detail-sleeve) .record:not(.is-spinning) {
  /* Center the 96% disc under the square sleeve within the 1.36:1 artwork. */
  translate: calc(-100% * .38 / .96) 0;
  transition:translate .46s .34s cubic-bezier(.45,0,.22,1), box-shadow .38s .34s;
  box-shadow: none;
}
@media (prefers-reduced-motion: reduce) {
  :is(.stage-art,.record-stage):has(.stage-sleeve,.detail-sleeve) .record { transition-duration: .24s !important; transition-delay:0s !important; }
}
.stage-sleeve {
  position: absolute; left: 0; height: 100%; aspect-ratio: 1; object-fit: cover;
  border-radius: 9px; box-shadow: 0 22px 38px -12px #0005, 5px 0 12px #0003;
}
.stage-title { min-width: 0; max-width: 100%; }
.stage-title h2, .stage-title p { margin: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.stage-title h2 { font-size: clamp(24px, 2.4vw, 36px); color: var(--text-strong); }
.stage-title p { color: var(--text-2); margin-top: 5px; font-size: 16px; }
.stage-lyrics { display: flex; min-height: 0; flex-direction: column; }
.stage-lyrics :deep(.lyric-panel) {
  flex: 1; max-height: none; min-height: 0; padding: 0; background: transparent; border: 0; scrollbar-width: none;
  mask-image: linear-gradient(transparent, black 15%, black 85%, transparent); overscroll-behavior: contain;
}
.stage-lyrics :deep(.lyric-panel:has(.lyric-line)) { container-type: size; }
.stage-lyrics :deep(.lyric-entry:first-child) { margin-top: calc(50cqh - 1.25em); }
.stage-lyrics :deep(.lyric-entry:last-child) { margin-bottom: calc(50cqh - 1.25em); }
.stage-lyrics :deep(.lyric-line) { padding-block: clamp(7px, 1.35vh, 18px); }
.stage-lyrics :deep(.empty-lyrics) { margin-top: 30%; }
.stage-lyrics :deep(.plain-lyrics) { padding-block: 15vh; font-size: var(--lyric-size); line-height: 2.1; }
.stage-controls { margin-top: 14px; display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; }
.stage-tools { display:flex; align-items:center; justify-self:end; gap:14px; }
@media(max-width:800px) { .stage-tools { margin-left:5px; } }
.stage-controls .mini-volume { width: 130px; justify-self: end; }
.stage-quality, .stage-footer p { color: var(--text-2); font-size: 13px; }
.stage-footer p { text-align: center; }
.stage-transport { gap: clamp(6px, 1.5vw, 24px); }
.stage-mode { width: 44px; height: 44px; padding: 0; border-color: transparent; border-radius: 50%; }
.stage-mode svg { width: 21px; height: 21px; }
.stage-transport::after { content:''; width:44px; }
.playback-mode[data-feedback]::after {
  content: attr(data-feedback); position: absolute; z-index: 5; bottom: calc(100% + 8px);
  left: 50%; transform: translateX(-50%); pointer-events: none; white-space: nowrap;
  font-size:12px; font-weight:500; line-height:1.4; padding: 6px 11px; border-radius: 9px;
  background: var(--surface-raised); color: var(--text-strong); border: 1px solid var(--border);
  box-shadow: var(--shadow-drop);
}
.playback-mode { position:relative; transition: background-color .18s, color .18s, transform .12s; }
.playback-mode:enabled:active { transform: scale(.9); }
.stage-transport .stage-mode.active, .player-actions .player-option.active, .mini-actions .mini-mode.active {
  color:var(--primary); background:var(--primary-a10); border-color:var(--primary-a25);
}
.playback-mode.active svg { stroke-width: 2.3; }
.mode-tap-leave-active { display: none; }
.mode-tap-enter-active { animation: mode-tap .36s ease-out; }
@keyframes mode-tap {
  0% { transform: scale(.65) rotate(-14deg); }
  55% { transform: scale(1.2) rotate(4deg); }
  100% { transform: none; }
}
@media (prefers-reduced-motion: reduce) {
  .mode-tap-enter-active { animation: mode-flash .3s ease-out !important; }
  @keyframes mode-flash { from { opacity: .25; } to { opacity: 1; } }
}
.stage-mode:disabled { opacity: .45; cursor: default; }
.stage-transport .player-icon { height: 42px; width: 42px; color: var(--text-strong); }
.stage-transport .player-play { width: 56px; height: 56px; color: var(--ink-on-fill); }
.stage-transport .player-icon :deep(.anticon) { font-size: 22px; }
@media (max-width: 800px) {
  .stage-layout { gap: 10px; padding-bottom: max(16px, env(safe-area-inset-bottom)); }
  .stage-main { grid-template-columns: 100%; grid-template-rows: auto minmax(0, 1fr); gap: 12px; }
  .stage-art { height: min(22dvh, 47vw); }
  .stage-album { gap: 12px; }
  .stage-title h2 { font-size: 22px; }
  .stage-title p { font-size: 14px; margin-top: 0; }
  .stage-lyrics :deep(.lyric-line) { font-size: 17px; }
  .stage-controls { display: flex; justify-content: center; }
  .stage-transport { gap: 0; width: 100%; justify-content: space-between; max-width: 380px; }
  .stage-controls .mini-volume, .stage-quality { display: none; }
}
@media (max-height: 560px) {
  .stage-layout { gap: 8px; padding-block: 8px; }
  .stage-main { grid-template-columns: 43% 55%; gap: 2%; grid-template-rows: 100%; }
  .stage-art { height: min(24dvh, 23vw); }
  .stage-album { gap: 4px; }
  .stage-title h2 { font-size: 17px; }
  .stage-title p { font-size: 12px; }
  .stage-controls { margin-top: 6px; }
  .stage-transport .player-play { width: 42px; height: 42px; }
}

.stage-header, .stage-footer, .stage-lyrics :deep(.lyric-tools) {
  transition: opacity .3s ease, translate .3s ease;
}
.controls-hidden :is(.stage-header, .stage-footer), .controls-hidden .stage-lyrics :deep(.lyric-tools) {
  opacity: 0;
  pointer-events: none;
}
.controls-hidden .stage-header { translate: 0 -6px; }
.controls-hidden .stage-footer { translate: 0 6px; }
.controls-hidden { cursor: none; }
.pure-stage :is(.stage-header,.stage-footer), .pure-stage .stage-lyrics :deep(.lyric-tools) { visibility:hidden; }
.pure-exit {
  position:absolute; top:20px; right:24px; z-index:4; display:flex; align-items:center; gap:8px;
  background:var(--primary-a15); color:var(--text-strong); border:1px solid var(--border);
  padding:10px 16px; border-radius:24px; font-size:14px; cursor:pointer; transition:opacity .2s;
}
.pure-stage:not(.pure-awake) .pure-exit:not(:hover,:focus-visible) { opacity:0; pointer-events:none; }
.pure-stage:is(.pure-awake,:has(.pure-exit:hover,.pure-exit:focus-visible),.drawer-open) { cursor:auto; }
.pure-progress { position:absolute; z-index:3; bottom:0; inset-inline:0; height:2px; background:var(--border); pointer-events:none }
.pure-progress i { display:block; height:100%; background:var(--primary); transform-origin:left; transition:transform .2s linear }
/* The sleeve is one unit wide and the disc is .96 units wide in a 1.36 unit stage. */
:is(.stage-art,.record-stage) { --pocket: -39.5833%; }
:is(.stage-art,.record-stage):not(:has(.stage-sleeve,.detail-sleeve)) { --pocket:50% }
.record.disc-swap-leave-active { transition:none !important; animation:disc-return calc(var(--exchange) * .32) ease-in both }
.record.disc-swap-enter-active { transition:none !important; animation:disc-release var(--exchange) both }
.sleeve-swap-leave-active {
  pointer-events:none;
  animation:sleeve-out calc(var(--exchange) * .46) ease-in both;
}
.sleeve-swap-enter-active { animation:sleeve-in calc(var(--exchange) * .74) both }
.mini-swap-leave-active { animation:mini-out calc(var(--exchange) * .32) ease-in both }
.mini-swap-enter-active { animation:mini-in calc(var(--exchange) * .68) var(--glide) both }
@keyframes disc-return {
  0% { opacity:1 }
  85% { opacity:1 }
  100% { translate:var(--pocket) 0; rotate:-14deg; opacity:0 }
}
@keyframes disc-release {
  0%, 24% { translate:var(--pocket) 0; rotate:-32deg; opacity:0 }
  32%, 48% { translate:var(--pocket) 0; rotate:-28deg; opacity:1; animation-timing-function:var(--glide) }
  100% { rotate:0deg; opacity:1 }
}
@keyframes sleeve-out {
  from { opacity:1; transform:none }
  to { opacity:0; transform:translate(calc(-12% * var(--step)),3%) rotate(calc(-5deg * var(--step))) scale(.93) }
}
@keyframes sleeve-in {
  0%, 20% { opacity:0; transform:translate(calc(16% * var(--step)),-3%) rotate(calc(5deg * var(--step))) scale(.94); animation-timing-function:var(--glide) }
  78% { opacity:1; transform:translateX(calc(-.7% * var(--step))) scale(1.004) }
  100% { opacity:1; transform:none }
}
@keyframes mini-out {
  to { transform:translateX(calc(-24% * var(--step))) rotate(calc(-24deg * var(--step))) scale(.8); opacity:0 }
}
@keyframes mini-in {
  0%, 18% { transform:translateX(calc(24% * var(--step))) rotate(calc(32deg * var(--step))) scale(.8); opacity:0 }
}
.art-fade-enter-active, .art-fade-leave-active { transition: opacity .38s ease; }
.stage-blur.art-fade-enter-active, .stage-blur.art-fade-leave-active { transition-duration: 1.2s; }
.art-fade-enter-from, .art-fade-leave-to { opacity: 0; }
.track-fade { animation: track-arrive .3s .1s var(--glide) backwards; }
@keyframes track-arrive { from { opacity: 0; translate: 0 4px; } }
@media (prefers-reduced-motion: reduce) {
  .art-fade-enter-active, .art-fade-leave-active { transition-duration: .18s !important; }
  .track-fade { animation: track-dissolve .18s ease-out !important; }
  .stage-header, .stage-footer, .stage-lyrics :deep(.lyric-tools) { transition: opacity .18s ease !important; }
}
@keyframes track-dissolve { from { opacity: 0; } }
@media(min-width:801px) {
  .player-icon.player-option span { position:absolute; clip-path:inset(50%); width:1px; height:1px; overflow:hidden; }
  .player-icon.player-option { border-radius:50%; width:36px; height:36px; place-content:center; }
  .player-option svg { width:20px; height:20px; }
  .mini-song:hover .record { box-shadow:0 0 0 2px var(--primary); }
}
.record-stage:has(.detail-sleeve) .art-control { width:73.53%; margin-left:0; border-radius:7px; }
.art-control { position:absolute; inset:0; margin:auto; z-index:2; display:grid; place-items:center; height:100%; aspect-ratio:1; border-radius:50%; opacity:0; transition:opacity .2s; background:#0005; border:none; font-size:32px; color:white; cursor:pointer; }
.art-control:is(:hover,:focus-visible) { opacity:1; }
.stage-sleeve { box-shadow:0 18px 38px #0004,0 3px 8px #0003; }
.listening-stage.plain::before { background:none; }
.listening-stage::after {
  content:''; position:absolute; inset:0; z-index:-1; pointer-events:none;
  background:radial-gradient(ellipse at 42% 46%,transparent 45%,color-mix(in srgb,var(--bg) 32%,transparent));
  transition:opacity .6s; opacity:.62;
}
.listening-stage.plain::after { content:none }
.pure-stage::after { opacity:1 }
.pure-stage .stage-blur,.touch-stage .stage-blur { opacity:.14 }
.touch-stage.flowing::before { animation-duration:70s }
.pure-stage.flowing::before { opacity:.7 }
.listening-stage .stage-blur.art-fade-enter-from,.listening-stage .stage-blur.art-fade-leave-to { opacity:0; }
.key-hint {
  pointer-events:none; position:fixed; left:50%; translate:-50% 0; bottom:112px; z-index:1100;
  padding:9px 18px; border-radius:16px; color:var(--text-strong); font-size:14px; font-weight:600;
  font-variant-numeric:tabular-nums; text-align:center; white-space:nowrap;
  background:color-mix(in srgb,var(--surface-raised) 90%,transparent); backdrop-filter:blur(14px);
  border:1px solid var(--primary-a15); box-shadow:0 5px 20px #0002;
}
.key-hint.theater { bottom:auto; top:3vh; padding:12px 22px; font-size:16px; }
.key-hint span,.key-hint i { display:block; border-radius:4px; height:4px; }
.key-hint span { width:118px; margin-top:7px; background:var(--primary-a15); }
.key-hint i { transform-origin:left; background:var(--primary); }
.hint-enter-active,.hint-leave-active { transition:opacity .14s; }
.hint-enter-from,.hint-leave-to { opacity:0; }
.mini-song button { display:block; color:inherit; padding:0; cursor:pointer; background:none; border:0; line-height:1.5; text-align:left; }
.mini-song button:hover { color:var(--primary); }
.mini-song .mini-title { max-width:100%; overflow:hidden; }
.mini-song > .track-fade { overflow:hidden; }
.mini-song .mini-cover { flex:none; }
.mini-cover { display:grid; place-items:center }
.mini-cover .record { display:grid; grid-area:1/1 }
.mini-song .mini-title:hover { color:var(--primary); }
.mini-title.long:hover strong { width:max-content; animation:marquee 5s ease-in-out infinite alternate; }
@keyframes marquee { 0%,12% { transform:translateX(0) } 88%,100% { transform:translateX(var(--shift)) } }
.mini-song small { display:flex; align-items:center; gap:6px; }
@media (max-width:800px) and (prefers-reduced-motion:no-preference) {
  .mini-song .caption-line { container-type:inline-size; width:100% }
  .caption-line span { flex:none; animation:caption-in .22s ease-out,caption-scroll 7s 1.2s linear forwards }
  .caption-line span.still { animation-play-state:running,paused }
}
@keyframes caption-in { from { opacity:0; translate:0 3px } }
@keyframes caption-scroll { to { transform:translateX(min(0px,100cqw - 100%)) } }
.mini-song small button { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.mini-quality { font-size:10px; padding:0 4px; border:1px solid var(--border); border-radius:5px; flex:none; }
.mini-actions .mini-mode svg { width:19px; height:19px; flex:none; }

@media(max-width:1099px) {
  .mini-actions .mini-mode,.mini-quality,.mini-inner .fold { display:none; }
}
@media(min-width:1100px) {

  .mini-player.folded { inset:auto 22px 22px auto; border:1px solid var(--border); border-radius:40px; padding:0 12px 0 15px; overflow:visible; }
  .folded .mini-inner { display:flex; width:auto; height:66px; gap:8px; }
  .folded .mini-song { margin-right:9px; }
  .folded .mini-actions { gap:10px; }
  .folded .mini-inner .fold { margin-left:2px; }
  .folded .mini-inner > :not(.mini-actions,.mini-tools,.grip,.mini-song),.folded .mini-actions > :not(.player-play,[aria-label="下一首"]),.folded .mini-song > span { display:none; }
}
@media(min-width:1200px) {
  .drawer-open .stage-controls { grid-template-columns:1fr auto 1fr; }
  .stage-layout { transition:width .25s ease; }
  .drawer-open .stage-layout { width:min(calc(100% - 448px),1240px); margin-left:max(28px,calc((100% - 1644px)/2)); }
  .drawer-open .stage-art { height:min(34dvh,20vw,360px); }
  .drawer-open .stage-transport { gap:6px; }
}
.mini-player { border-color:var(--border-2); box-shadow:0 -8px 32px #0001; }
@supports (backdrop-filter:blur(1px)) {
  .mini-player { background:color-mix(in srgb,var(--surface-raised) 87%,transparent); backdrop-filter:blur(24px) saturate(125%); }
}
.mini-tint { border-radius:inherit; clip-path:inset(0 round 40px); opacity:.09; }
.folded-hint { display:none; }
@media(min-width:1100px) {
  .mini-player.folded { box-shadow:0 8px 30px #0003,0 0 0 1px var(--primary-a06); }
  .folded-hint { display:grid; position:absolute; right:0; bottom:calc(100% + 9px); gap:5px 10px; grid-template-columns:minmax(0,1fr) auto; width:225px; padding:13px 15px; color:var(--text-2); background:var(--surface-raised); border:1px solid var(--border-2); border-radius:15px; box-shadow:var(--shadow-float); opacity:0; visibility:hidden; transform:translateY(4px); transition:.2s; pointer-events:none; }
  .folded-hint strong,.folded-hint span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .folded-hint strong { grid-column:1/-1; color:var(--text-strong); }
  .folded-hint span,.folded-hint small { font-size:12px; font-variant-numeric:tabular-nums; }
  .folded-hint i { grid-column:1/-1; height:3px; border-radius:3px; margin-top:4px; background:linear-gradient(90deg,var(--primary) var(--played),var(--track) var(--played)); }
  .folded:hover .folded-hint,.folded:has(:focus-visible) .folded-hint { opacity:1; visibility:visible; transform:none; }
}
.stage-title h2 { font-weight:700; letter-spacing:.01em; }
.stage-title p { color:var(--text-2); }
.stage-sleeve { border-radius:13px; }
.stage-art::before {
  content:''; position:absolute; inset: -24% -16%; pointer-events:none;
  background: radial-gradient(ellipse 41% 50% at 40% 50%, var(--ambient), transparent);
}
.plain .stage-art::before { display:none; }
.stage-quality {
  position:relative; display:inline-flex; align-items:center; gap:8px; justify-self:start;
  padding:7px 12px; border-radius:18px; border:1px solid var(--border);
  background:color-mix(in srgb,var(--surface-raised) 58%,transparent); color:var(--text);
}
.stage-quality select { position:absolute; inset:0; width:100%; height:100%; opacity:0; cursor:pointer; }
.stage-quality select:disabled { cursor:wait; }
.stage-quality:is(:hover,:focus-within) { color:var(--primary); border-color:var(--primary); }
@media(max-width:800px) { .stage-quality { display:none; } }
.mini-cover { position:relative; border-radius:50%; }
.cover-zoom { position:absolute; inset:0; z-index:1; opacity:0; border-radius:50%; display:grid; place-items:center;
  color:white; background:#0007; transition:opacity .2s; }
.mini-cover:is(:hover,:focus-visible) .cover-zoom { opacity:1; }
.paused .player-play { box-shadow:none; }
.folded .mini-cover::before { content:''; position:absolute; inset:-4px; border-radius:50%;
  background:conic-gradient(var(--primary) var(--played), var(--track) 0);
  mask:radial-gradient(closest-side, transparent calc(100% - 2px), black calc(100% - 1px)); }
.listening-stage { transition:--ambient .75s ease, --ambient-edge .75s ease; }
.mini-tools { display:contents; }
.pip-button[aria-pressed=true] { color:var(--primary); }
.stage-buttons { display:flex; align-items:center; gap:10px; }
.flowing::before { inset:-12%; transition:opacity .65s; animation:drift 55s ease-in-out infinite alternate paused; }
.flowing.moving::before { animation-play-state:running; }
.listening-stage.flowing { overflow:hidden; }
@keyframes drift { from { transform:translate(-7%,4%); } to { transform:translate(8%,-5%); } }

.shortcut-layer { position:fixed; inset:0; z-index:1100; background:#0005; display:grid; place-items:center; }
.shortcut-layer section,.float-menu { background:var(--surface-raised); color:var(--text-strong); border:1px solid var(--border); border-radius:16px; box-shadow:var(--shadow-float); }
.shortcut-layer section { width:min(92vw,360px); padding:20px 24px; max-height:90dvh; overflow:auto; }
.shortcut-layer h3 { color:inherit; line-height:34px; margin-bottom:14px; }
.shortcut-layer button { float:right; }
.shortcut-layer p { display:flex; justify-content:space-between; margin:8px 0; font-size:14px; }
.shortcut-layer kbd { color:var(--primary); }
.float-menu { display:grid; position:absolute; bottom:calc(100% + 8px); right:2%; z-index:5; padding:6px; width:166px; max-height:55vh; overflow:auto; }
.float-menu.below { top:calc(100% + 8px); bottom:auto; }
.float-menu button { font-size:14px; color:inherit; padding:9px 12px; cursor:pointer; text-align:left; border:0; background:none; border-radius:10px; }
.float-menu button:hover { color:var(--primary); background:var(--primary-a10); }
.mini-player:has(.float-menu) .folded-hint { display:none; }
@media(min-width:1100px) {
  .mini-player:not(.folded) .mini-inner {
    grid-template-columns:minmax(0,1fr) minmax(280px,38%) minmax(0,1fr);
    grid-template-rows:40px 20px; gap:0 10px; align-content:center;
  }
  .mini-player:not(.folded) .mini-inner > * { grid-row:1/3; }
  .mini-player:not(.folded) .mini-inner .mini-actions { grid-area:1/2; justify-self:center; padding-right:38px; }
  .mini-player:not(.folded) .mini-inner :deep(.player-progress) { grid-area:2/2; }
  .mini-player:not(.folded) .mini-tools { display:flex; align-items:center; justify-content:flex-end; gap:clamp(2px,.5vw,10px); }
  .mini-player.folded .mini-inner > .mini-tools { display:flex; }
  .folded .mini-tools > :not(.fold) { display:none; }
  .mini-player:not(.folded) .mini-volume { justify-self:end; width:clamp(102px,11vw,144px); }
  .mini-player:not(.folded) .player-play { height:36px; width:36px; }
  .mini-player.folded.positioned { right:auto; bottom:auto; width:max-content; }
  .mini-player.folded .mini-inner .grip { display:grid; cursor:grab; touch-action:none; padding:10px 2px; color:var(--text-3); }
  .mini-player.folded .mini-inner .grip:active { cursor:grabbing; }
}
@media(max-width:1099px) { .mini-inner .grip { display:none; } }
@media(max-width:600px) { .stage-buttons { gap:0; } }
.mini-player.lowSpace .folded-hint { top:calc(100% + 9px); bottom:auto; }
@media(max-width:620px) {
  .stage-buttons .pip-button, .stage-buttons [aria-label="快捷键"] { display:none; }
}
.artist-link { padding:0; border:none; color:inherit; background:none; cursor:pointer; }
.artist-link:hover { color:var(--primary); }
.step-button { position:relative; }
@media(min-width:901px) {
  .stage-buttons { gap:5px; padding:3px 5px; background:color-mix(in srgb,var(--surface-raised) 42%,transparent); border-radius:24px; border:1px solid var(--border); }
  .stage-buttons .stage-exit { border:none; background:none; padding:6px 10px; }
  .stage-buttons .stage-exit:hover { background:var(--primary-a10); }
  .stage-main { grid-template-columns:44% 52%; gap:4%; }
  .stage-art { transition:translate .52s cubic-bezier(.22,.7,.22,1),scale .7s ease; }
  .stage-art:has(.stage-sleeve):not(:has(.is-spinning)) { translate:13.235% 0; transition-delay:.34s,0s; }
  .controls-hidden .stage-art { scale:1.03; }
}
@media(min-width:1100px) {
  .mini-player:not(.folded) .mini-cover .record { height:52px; width:52px; }
  .mini-player:not(.folded) :deep(.player-progress) { gap:12px; }
}
@media(min-width:1350px) {
  .mini-player:not(.folded) .mini-volume { width:160px; }
  .mini-player:not(.folded) :deep(.volume-value) { display:block; font-size:11px; color:var(--text-2); min-width:32px; font-variant-numeric:tabular-nums; }
}
.retry-inline { color:var(--primary); padding:4px 12px; background:var(--primary-a10); border:none; cursor:pointer; border-radius:12px; }
.stage-sleeve { cursor:zoom-in; transition:translate .25s ease; }
.stage-sleeve[aria-disabled="true"] { cursor:default }
.stage-sleeve:hover { translate:0 -4px; }
@media(min-width:1100px) {
  .stage-controls .mini-volume { width:166px; }
  .stage-controls :deep(.volume-value) { display:block; min-width:34px; text-align:right; font-size:12px; color:var(--text-2); font-variant-numeric:tabular-nums; }
  .folded.leftDock .folded-hint { left:calc(100% + 8px); right:auto; }
  .folded:not(.leftDock) .folded-hint { right:calc(100% + 8px); }
  .mini-player.folded .folded-hint { top:50%; bottom:auto; translate:0 -50%; border-radius:20px; padding:9px 15px; gap:2px 8px; transform:translateX(6px); }
  .mini-player.folded:hover .folded-hint { transform:none; transition-delay:.3s; }
}
@supports (appearance:base-select) {
  .stage-quality select,.stage-quality select::picker(select) { appearance:base-select; }
  .stage-quality select::picker(select) { background:var(--surface-raised); color:var(--text-strong); border:1px solid var(--border); border-radius:14px; padding:5px; box-shadow:var(--shadow-drop); min-width:165px; }
  .stage-quality option { padding:9px 12px; border-radius:9px; cursor:pointer; }
  .stage-quality option:is(:checked,:hover) { color:var(--primary); background:var(--primary-a10); }
}
:global(.stop-recovery button),:global(.resume-online) { padding:4px 9px; border:0; border-radius:8px; margin-left:6px; color:var(--primary); background:var(--primary-a10); cursor:pointer; }
.view-switch { color:var(--primary); background:var(--primary-a10); border:none; padding:10px 14px; border-radius:20px; }
@media(max-width:800px) {
  .player-actions { grid-template-columns:repeat(2,1fr) 60px repeat(2,1fr); gap:2px; }
  .player-actions .playback-options { display:contents; }
  .playback-options .player-option.playback-mode { display:grid; order:-1; place-items:center; height:44px; width:44px; }
  .playback-options .player-option.playback-mode > span,.playback-options .player-option:not(.playback-mode),.player-actions .player-volume { display:none; }
  .playback-options .playback-mode svg { width:21px;height:21px; }

  .player-actions > .player-icon:is(:first-child,:nth-child(3)) { justify-self:center; }
  .mini-inner { grid-template-columns:minmax(0,1fr) auto auto auto; padding-inline:5px; }
  .mini-actions [aria-label="上一首"],.mini-tools .stage-open { display:none; }
  .mini-actions .player-icon,.mini-tools .more { width:38px;height:42px; }
  .mini-actions .player-play { width:42px; }
  .mini-song { touch-action:pan-y; user-select:none; -webkit-touch-callout:none; }
  .mini-inner .mini-song .mini-cover { display:grid; place-items:center }
.mini-cover .record { display:grid; grid-area:1/1 }
  .mini-song :is(strong,small) { max-width:100%; }
  .stage-buttons .player-icon:not(.zoom-phone) { display:none; }
  .stage-buttons .stage-exit { padding:8px 10px; }
  .stage-art .stage-sleeve { cursor:pointer; }
  .stage-art .stage-sleeve:hover { translate:0 0; }
  .stage-transport { min-width:0; flex:1; }
  .stage-tools { margin-left:0; }
  .stage-main:not(.text-view) .stage-lyrics :deep(.lyric-tools) { display:none; }
}
@media(max-width:800px) and (min-height:561px) {
  .stage-main:not(.text-view) { align-content:center; grid-template-rows:auto minmax(0,155px); gap:18px; }
  .stage-main:not(.text-view) .stage-art { height:min(30dvh,60vw); }
  .stage-main:not(.text-view) .stage-lyrics :deep(.lyric-panel) { overflow:hidden; }
  .stage-main:not(.text-view) .stage-lyrics :deep(.lyric-line:not(.nearby,.active)) { opacity:0; }
  .stage-main:not(.text-view) .stage-lyrics :deep(.lyric-panel:not(:has(.active)) .lyric-line) { opacity:.8; }
  .stage-main.text-view .stage-album { display:flex; justify-content:center; align-items:center; gap:18px; text-align:left; }
  .stage-main.text-view .stage-art { height:50px; flex:none; }
  .stage-main.text-view h2 { font-size:17px; }
  .stage-main.text-view p { font-size:12px; }
  .stage-main.text-view .stage-lyrics :deep(.lyric-tools) { flex-wrap:wrap; }
}
.extras { position:relative; }
.extra-panel { position:absolute; top:100%; right:0; padding:10px; background:var(--surface-raised); border:1px solid var(--border); border-radius:14px; width:192px; box-shadow:var(--shadow-drop); z-index:9; }
.extra-panel .volume-control { display:flex; align-items:center; gap:8px; }
.extra-panel > button { width:100%; background:var(--primary-a10); color:var(--primary); border-radius:9px; border:0; padding:10px; margin-top:8px; }
@media(max-width:800px) {
  .player-kicker { gap:4px; }
  .player-kicker > span:first-child { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .player-kicker .stage-open { flex:none; }
  .stage-buttons .zoom-phone { width:36px; }
  .stage-title { overflow:hidden; }
}

.mini-choice { display:block; width:100%; min-height:44px; border:none; background:none; color:var(--text-strong); border-radius:12px; text-align:left; padding:0 14px }
.mini-choice[aria-pressed=true] { color:var(--primary); background:var(--primary-a10) }
.sheet-quality { display:flex; justify-content:space-between; align-items:center; padding-bottom:8px }
.sheet-quality select { color:inherit; background:var(--surface-muted); padding:10px; border-radius:10px; border:1px solid var(--border) }
@media(max-width:800px) {
  .stage-header,.stage-art { touch-action:pan-x }
  .stage-header > .player-icon { width:44px; height:44px }
  .stage-header strong { font-size:15px; letter-spacing:.08em }
  .stage-layout { transition:transform .24s,opacity .24s }
  .mini-song { position:relative; overflow:hidden }
  .mini-song > :not(.peek) { transition:translate .24s ease-out }
  .mini-song:has(.peek) > * { transition:none }
  .peek { position:absolute; inset:0; display:flex; align-items:center; gap:9px; pointer-events:none }
  .peek img { width:40px; height:40px; border-radius:9px; object-fit:cover }
  .player-top { grid-template-columns:clamp(92px,29vw,118px) minmax(0,1fr); gap:14px }
  .player-identity h2 { font-size:18px; line-height:1.4 }
  .player-visualizer { margin-top:9px; max-width:100% }
}

@media(max-width:800px){
  .mini-player:not(.folded) {
    inset:auto 10px calc(9px + env(safe-area-inset-bottom)); padding:0; border:1px solid var(--border);
    border-radius:22px; box-shadow:0 9px 32px #0003; backdrop-filter:blur(22px) saturate(135%);
    background:linear-gradient(115deg,color-mix(in srgb,var(--mini-tone) 55%,transparent),transparent 70%),color-mix(in srgb,var(--surface-raised) 91%,transparent)
  }
  .mini-player .mini-inner { grid-template-columns:minmax(0,1fr) auto auto; padding-inline:10px 5px; gap:1px }
  .mini-player .mini-song { touch-action:none; gap:7px }
  .mini-player .mini-actions .player-icon,.mini-player .mini-tools .more,.mini-player :deep(.mini-tools .queue-trigger) { width:44px; height:44px }
  .mini-player .mini-tools { display:flex; align-items:center; gap:0 }
  .mini-player .mini-inner { width:100%; box-sizing:border-box; touch-action:none }
  .mini-player .mini-tint { border-radius:inherit; clip-path:inset(0 round 22px) }
  .mini-player .mini-tools :deep(.queue-trigger small) { display:none }
  .stage-pages { height:26px; margin:0 auto 5px; padding:0 16px; border:none; background:none; display:flex; gap:6px; align-items:center }
  .stage-pages i { width:6px; height:6px; border-radius:6px; background:var(--text-3); opacity:.45; transition:width .2s }
  .stage-pages .selected { background:var(--primary); opacity:1; width:17px }
  .stage-title p { margin-top:5px }
  .stage-main .stage-art { touch-action:none }
}
@media(max-width:365px) {
  .mini-player .mini-tools .more { width:32px }
  .mini-player .mini-actions .step-button,.mini-player :deep(.mini-tools .queue-trigger) { width:36px }
  .mini-player .mini-inner { padding-inline:7px 3px }
}
@media(max-width:800px) and (orientation:portrait) and (min-height:561px){
  .stage-main:not(.text-view) { grid-template-rows:minmax(0,auto) minmax(0,clamp(80px,17dvh,160px)); gap:12px }
  .stage-main:not(.text-view) .stage-art { height:min(64vw,34dvh,calc(60dvh - 175px)) }
  .stage-main .stage-title { max-width:88vw }
  .stage-main .stage-title h2,.stage-main .stage-title p { white-space:nowrap; text-overflow:ellipsis; overflow:hidden }
}
@media(orientation:landscape) and (max-height:560px){
  .stage-pages { display:none }
  .stage-layout { width:100%; box-sizing:border-box; padding-inline:max(18px,env(safe-area-inset-left)) max(18px,env(safe-area-inset-right)); padding-block:4px max(6px,env(safe-area-inset-bottom)); gap:4px }
  .stage-header { height:36px }
  .stage-main .stage-art { height:min(30dvh,21vw) }
  .stage-main .stage-title { max-width:36vw }
  .stage-title h2,.stage-title p { overflow:hidden; white-space:nowrap; text-overflow:ellipsis }
  .stage-main .stage-art { touch-action:pan-x }
}

@media(orientation:landscape) and (max-height:560px) {
  .touch-stage .stage-header .player-icon { width:42px; height:36px }
  .touch-stage .stage-lyrics :deep(.lyric-tools),.touch-stage .stage-quality,.touch-stage .mini-volume { display:none }
  .touch-stage .stage-controls { display:flex; justify-content:center }
  .touch-stage .stage-transport { width:min(380px,70%); justify-content:space-evenly }
  .touch-stage .stage-tools { margin-left:0 }
}
@media(max-width:800px) and (prefers-reduced-motion:no-preference) {
  .mini-player:not(.folded) { transition:translate .23s ease-out,scale .23s ease-out }
  .mini-player .mini-title.long strong { width:max-content; animation:marquee 7s 1.6s ease-in-out infinite alternate }
  .mini-cover { border-radius:50%; transition:box-shadow .45s }
  .mini-player:not(.paused) .mini-cover { box-shadow:0 0 14px color-mix(in srgb,var(--primary) 38%,transparent) }
}
.waiting::after { content:''; position:absolute; inset:-3px; border:2px solid transparent; border-top-color:var(--primary); border-radius:50%; pointer-events:none; animation:busyRing .85s linear infinite; z-index:4 }
/* Match the square sleeve, excluding the exposed part of the vinyl. */
.stage-loader {
  position:absolute; inset:0 auto 0 0; height:100%; aspect-ratio:1;
  display:grid; place-items:center; pointer-events:none; z-index:4;
  animation:loader-in .16s .12s ease-out backwards;
}
.stage-art:not(:has(.stage-sleeve)) .stage-loader { inset-inline:0; margin-inline:auto }
.stage-loader::before, .stage-loader::after {
  content:''; grid-area:1 / 1; aspect-ratio:1; box-sizing:border-box; border-radius:50%;
}
.stage-loader::before {
  width:clamp(28px,20%,52px); background:rgb(14 16 22 / 62%); backdrop-filter:blur(8px);
  border:1px solid #fff3; box-shadow:0 3px 14px #0003;
}
.stage-loader::after {
  width:clamp(16px,11%,28px); border:2.5px solid #ffffff40; border-top-color:white;
  border-right-color:white; animation:busyRing .85s linear infinite;
}
@keyframes loader-in { from { opacity:0; scale:.94 } }
@keyframes busyRing { to { transform:rotate(360deg) } }
.touch-stage.quiet-stage :is(.stage-header,.stage-footer) { opacity:0; pointer-events:none }
.touch-stage .stage-main { touch-action:pan-y pinch-zoom }
.touch-stage .stage-header { padding-inline:max(0px,env(safe-area-inset-left)) max(0px,env(safe-area-inset-right)) }
.touch-stage .stage-title :is(h2,p) { min-width:0; text-wrap:balance }
@media(max-width:800px) {
  .mini-player:not(.folded) { backdrop-filter:blur(26px) saturate(145%); background:linear-gradient(105deg,color-mix(in srgb,var(--mini-tone) 68%,transparent),transparent 75%),color-mix(in srgb,var(--surface-raised) 87%,transparent) }
  .mini-player .mini-inner .mini-song { gap:11px }
  .mini-player .mini-inner .mini-tools .more,.mini-player .mini-inner :deep(.mini-tools .queue-trigger) { width:44px; height:44px }
  .mini-player .mini-inner :deep(.scrubbing .player-seek) { background-size:100% 7px }
}
@media(max-width:365px){ .mini-player .mini-actions .step-button { display:none } }
@media(prefers-reduced-motion:no-preference) {
  .touch-stage .stage-blur.art-fade-enter-active,.touch-stage .stage-blur.art-fade-leave-active { transition-duration:1.4s }
  .touch-stage .stage-art :deep(.rotor)::after { content:''; position:absolute; inset:0; border-radius:50%; background:conic-gradient(transparent 12%,#ffffff18,transparent 36%,transparent 63%,#ffffff14,transparent 84%); pointer-events:none }
  .mini-player:not(.paused) .mini-cover:not(.waiting)::after { content:''; position:absolute; inset:-2px; border:1px solid var(--primary); border-radius:50%; animation:coverPulse 2.8s ease-in-out infinite alternate }
  @keyframes coverPulse { from{opacity:.18} to{opacity:.78} }
}
.player-play { grid-template-columns:100%; grid-template-rows:100% }
.play-symbol { display:block; position:relative; width:44%; aspect-ratio:1; pointer-events:none }
.play-symbol::before,.play-symbol::after {
  content:''; position:absolute; inset:0; background:currentColor;
  transition:clip-path .22s var(--glide);
}
.play-symbol::before { clip-path:polygon(20% 4%,57% 25%,57% 75%,20% 96%) }
.play-symbol::after { clip-path:polygon(56% 24%,99% 50%,99% 50%,56% 76%) }
.art-control .play-symbol { width:1em; height:1em }
.play-symbol.running::before,.play-symbol.running::after { transition-duration:.18s }
.play-symbol.running::before { clip-path:polygon(15% 7%,40% 7%,40% 93%,15% 93%) }
.play-symbol.running::after { clip-path:polygon(60% 7%,85% 7%,85% 93%,60% 93%) }
.mini-player { transition:translate .28s var(--glide), scale .28s var(--glide) }
.mini-player.mini-dock-enter-active,.mini-player.mini-dock-leave-active { transition:transform .26s var(--glide),opacity .2s }
.mini-dock-enter-from { opacity:0 }
.mini-dock-leave-to { opacity:0; transform:translateY(18px) }
.mini-dock-leave-active { pointer-events:none }
</style>
