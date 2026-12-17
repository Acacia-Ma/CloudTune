<script setup lang="ts">
import { useDownloadPermission } from '../utils/downloadPermission'
const canDownload = useDownloadPermission()
import MobileSheet from './MobileSheet.vue'
import { DownloadOutlined as SaveIcon } from '@ant-design/icons-vue'
import type { QueueEdit } from '../utils/playQueue'
import { scrubbingKey, offsetKey, useLyricDelay, queueContext, type RadioControls } from '../utils/playerContext'
import QueueToolbar from './QueueToolbar.vue'
import QueueBatch from './QueueBatch.vue'
import { useQueueFollow } from '../utils/queueFollow'
import { queueKeys } from '../utils/queueKeys'
import QueueRows from './QueueRows.vue'
import { nextTick, provide, computed, ref, useId, watch } from 'vue'
import { Alert, Button, Card, Descriptions } from 'ant-design-vue'
import type { SongDetails, Track } from '../types/music'
import { getQualityName } from '../utils/quality'
import QualitySelect from './QualitySelect.vue'
import { describeFailure } from '../utils/connectionError'
import { buildLyricFile } from '../utils/lyricExport'
import DownloadNotice, { type DownloadState } from './DownloadNotice.vue'
import AudioPlayer from './AudioPlayer.vue'
import LyricPanel from './LyricPanel.vue'

export type SongQualityRequest = { level: string; error?: string }

const props = withDefaults(defineProps<{
  song: SongDetails
  mobileLayout?: boolean
  selectedQuality?: string
  stageNotice?: string
  changingQuality?: boolean
  qualityRequest?: SongQualityRequest | null
  fallbackLevel?: string
  downloadVersion?: SongDetails | null
  queue?: Track[]
  queueSource?: string
  radioControls?: RadioControls
  pendingId?: Track['id'] | null
  focusLyrics?: boolean
  backdrop?: 'flow' | 'cover' | 'theme' | 'plain'
  preferred?: string
  autoplay?: boolean
  minimized?: boolean
  background?: boolean
  zipPack?: boolean
  audioState?: DownloadState
  lyricState?: DownloadState
  downloading?: boolean
  backLabel?: string
  showBack?: boolean
  smtc?: boolean
  ktvPalette?: string
  ktvColor?: string
  ktvEndColor?: string
  lyricTwoLine?: boolean
  lyricFormat?: 'lrc' | 'srt'
}>(), {
  queue: () => [],
  autoplay: false,
  downloading: false,
  showBack: false,
  backLabel: '返回曲目列表',
  smtc: false,
  ktvPalette: 'sea',
  ktvColor: '',
  ktvEndColor: '#62edac',
  lyricTwoLine: true,
  lyricFormat: 'lrc',
})

const emit = defineEmits<{
  recover: [position: number]
  stageQuality: [level: string]
  selectQuality: [level: string]
  download: [song: SongDetails, pack?:boolean]
  downloadLyrics: [song: SongDetails]
  back: []
  resume: []
  duration: [seconds: number]
  undo: []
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
  playerError: [message: string]
  selectTrack: [track: Track, autoplay: boolean]
  autoplayHandled: []
}>()

const mobilePanel = defineModel<'lyrics' | 'queue'>('mobilePanel', { default: 'lyrics' })
const downloadOpen = ref(false)
const audioPending = computed(() => props.downloading || props.audioState?.kind === 'pending')
const downloadPercent = computed(() => props.audioState?.progress?.percent)
watch(() => props.song.id, () => { downloadOpen.value = false })
const queuePane = ref<HTMLElement | null>(null)
function changePanel(panel:'lyrics'|'queue') {
  mobilePanel.value = panel
  if (panel === 'queue') nextTick(() => queuePane.value?.focus({preventScroll:true}))
}
const queueQuery = ref('')
const selection = ref<string[] | null>(null)
const keys = queueKeys(selection, e => emit('editQueue',e), () => emit('undo'))
const locate = ref(0)
const audioPlayer = ref<InstanceType<typeof AudioPlayer> | null>(null)
const ordered = computed(() => audioPlayer.value?.orderedTracks ?? props.queue)

useQueueFollow(queuePane, () => props.song.id, () => mobilePanel.value === 'queue', queueQuery, selection, locate, true)
const fileSlot = ref<HTMLElement | null>(null)
const qualityId = useId()
const rows = ref<InstanceType<typeof QueueRows>>()
const tools = ref<InstanceType<typeof QueueToolbar>>()
async function reveal(id:string) {
  if (audioPlayer.value?.reveal(id)) return
  mobilePanel.value = 'queue'
  queueQuery.value = ''
  selection.value = null
  await nextTick()
  tools.value?.resetSearch()
  await rows.value?.reveal(id)
}
defineExpose({ reveal,
  setOrder: (list: Track[], enabled: boolean) => audioPlayer.value?.setOrder(list, enabled),
  snapshot: () => audioPlayer.value?.snapshot(),
  orderedTracks: () => audioPlayer.value?.orderedTracks ?? props.queue,
  stopShuffle: () => audioPlayer.value?.stopShuffle(),
  toggle: () => audioPlayer.value?.togglePlayback(),
  pause: () => audioPlayer.value?.pauseAudio(),
})
const lyricFile = computed(() => buildLyricFile(props.song, props.lyricFormat))
const downloadSong = computed(() => props.downloadVersion ?? props.song)
const qualityFailure = computed(() => describeFailure(props.qualityRequest?.error || ''))
const qualityNotice = computed(() => {
  const request = props.qualityRequest
  if (!request) return ''
  if (qualityFailure.value.detail) return qualityFailure.value.title

  const requested = getQualityName(request.level)
  const source = downloadSong.value
  const actual = source.url && source.level ? getQualityName(source.level) : ''
  if (request.error) {
    if (!actual) return `「${requested}」切换失败。`
    const usage = props.downloadVersion ? '供下载' : '音源'
    return `「${requested}」切换失败，保留「${actual}」${usage}。`
  }
  if (actual && source.level !== request.level) {
    return `所选「${requested}」未返回，已回退为「${actual}」。`
  }
  return ''
})
const showDownloadSpecs = computed(() => canDownload && Boolean(props.downloadVersion || (props.song.url && audioPlayer.value?.unsupportedFormat)))
const downloadSize = computed(() => {
  const size = downloadSong.value.size || ''
  return Number.parseFloat(size) > 0 ? '约 ' + size.replace(/(\d)(?=[a-z])/i, '$1 ') : '未知'
})
const currentTime = ref(0)
const duration = ref(0)
provide(scrubbingKey,ref(false))
provide(offsetKey, useLyricDelay(() => props.song.id))
provide(queueContext, {
  undo: () => emit('undo'),
  next: computed(() => audioPlayer.value?.nextTrack),
  pending: computed(() => props.pendingId),
  elapsed: computed(() => props.song.resume?.position ?? currentTime.value),
  duration: computed(() => props.song.is_trial ? 0 : duration.value),
  mode: computed(() => audioPlayer.value?.modeLabel ?? ''),
  radio: computed(() => props.radioControls),
})
function onPlayerSelectTrack(track: Track, autoplay: boolean) {
  emit('selectTrack', track, autoplay)
}

watch(() => props.song.id, () => { currentTime.value = 0; duration.value = 0 }, { flush: 'sync' })

function onTimeUpdate(seconds: number) {
  currentTime.value = seconds
  emit('timeUpdate', seconds)
}

function onLyricSeek(seconds: number) {
  if (audioPlayer.value) audioPlayer.value.seekTo(seconds)
  else emit('seek', seconds)
}

</script>

<template>
  <article class="song-result" aria-label="歌曲详情">
    <Button v-if="showBack" type="link" class="back-to-tracks" @click="emit('back')">
      <span aria-hidden="true">←</span> {{ backLabel }}
    </Button>

    <Card class="result-card" :bordered="false">
      <section class="listen-app-shell" :class="{ 'has-queue': props.queue.length > 0 }" aria-label="音乐播放器">
        <div class="listen-player-card">
          <AudioPlayer
            ref="audioPlayer"
            :minimized="minimized"
            :lyric-two-line="lyricTwoLine"
            :background="background"
            @duration="duration = $event; emit('duration', $event)"
            @resume="emit('resume')" @audible="emit('audible')" @media-failure="emit('mediaFailure',$event)"
            @playing="emit('playing', $event)"
            @expand="emit('expand')"
            @close="emit('close')"
            :song="song"
            :queue="queue"
            :queue-source="queueSource" :preferred="preferred" :backdrop="backdrop" :pending-id="pendingId" :focus-lyrics="focusLyrics" @queue="changePanel(mobilePanel === 'queue' ? 'lyrics' : 'queue')"
            @prepare="emit('prepare',$event)" @extend="emit('extend')" @artist="emit('artist')"
            @edit-queue="emit('editQueue', $event)"
            :autoplay="autoplay"
            :stop-after-track="radioControls?.mode === 'off' && queueSource === '单曲播放'"
            :refreshing="changingQuality" :stage-notice="stageNotice"
            @stage-quality="emit('stageQuality', $event)"
            @recover="emit('recover', $event)"
            @switch-quality="emit('selectQuality', 'standard')"
            preserve-playback-on-source-change
            :smtc="smtc"
            :ktv-palette="ktvPalette"
            :ktv-color="ktvColor"
            :ktv-end-color="ktvEndColor"
            @play="emit('play')"
            @seek="emit('seek', $event)"
            @time-update="onTimeUpdate"
            @error="emit('playerError', $event)"
            @select-track="onPlayerSelectTrack"
            @autoplay-handled="emit('autoplayHandled')"
          />
          <section class="track-details" aria-label="歌曲信息">
            <Teleport :to="fileSlot || 'body'" :disabled="!mobileLayout || !fileSlot">
            <component :is="mobileLayout ? 'div' : 'details'" :key="song.id" :open="!mobileLayout" class="file-specs">
              <summary v-if="!mobileLayout">文件信息 <small>{{ downloadSong.type?.toUpperCase() }} {{ downloadSize }}</small></summary>
            <div v-if="!mobileLayout" class="file-strip song-metadata">
              <span>专辑 <b>{{ song.al_name || '未知专辑' }}</b></span>
              <span v-if="!showDownloadSpecs || downloadVersion">{{ downloadVersion ? '播放音频大小' : '文件大小' }} <b>{{ song.size || '未知' }}</b></span>
            </div>
            <Descriptions v-else class="song-metadata" size="small" bordered :column="1">
              <Descriptions.Item v-if="mobileLayout && downloadSong.type" label="文件格式">{{ downloadSong.type.toUpperCase() }}</Descriptions.Item>
              <Descriptions.Item label="专辑">{{ song.al_name || '未知专辑' }}</Descriptions.Item>
              <Descriptions.Item v-if="!showDownloadSpecs || downloadVersion" :label="downloadVersion ? '播放音频大小' : '文件大小'">{{ song.size || '未知' }}</Descriptions.Item>
            </Descriptions>
            <dl v-if="showDownloadSpecs" class="download-specs" aria-label="下载音频规格">
              <div>
                <dt>下载音质</dt>
                <dd>{{ getQualityName(downloadSong.level) || '未知' }}</dd>
              </div>
              <div>
                <dt>音频大小</dt>
                <dd>{{ downloadSize }}</dd>
              </div>
            </dl>
            </component>
            </Teleport>
            <p v-if="fallbackLevel || downloadVersion" class="download-format-note" role="status">已保留所选下载音质，当前播放使用 {{ getQualityName(song.level) || '原音质' }}。</p>
            <div class="player-section">
              <div class="detail-quality">
                <label :for="qualityId">{{ fallbackLevel || downloadVersion ? '下载音质' : '歌曲音质' }}</label>
                <QualitySelect :input-id="qualityId"
                  :value="(changingQuality ? selectedQuality : fallbackLevel || downloadSong.level) || selectedQuality || 'standard'"
                  :loading="changingQuality" @update:value="emit('selectQuality', $event)" />
              </div>
              <Button v-if="canDownload && audioPending" class="song-download transfer-active"
                type="primary" disabled aria-busy="true">
                <span v-if="downloadPercent != null" class="transfer-fill" aria-hidden="true"
                  :style="{ transform: 'scaleX(' + downloadPercent / 100 + ')' }"></span>
                <span class="transfer-label">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                    stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path class="transfer-arrow" d="M12 3v11m-5-5 5 5 5-5"/>
                    <path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>
                  </svg>
                  下载中
                </span>
              </Button>
              <div v-else-if="mobileLayout && canDownload" class="downloads">
                <Button type="primary" class="song-download" :aria-expanded="downloadOpen" @click="downloadOpen=true"><SaveIcon/> 下载</Button>
                <MobileSheet v-if="downloadOpen" title="下载歌曲" @close="downloadOpen=false">
                  <div class="save-summary">
                    <img v-if="song.pic" :src="song.pic" alt="" referrerpolicy="no-referrer">
                    <div><strong>{{song.name}}</strong><small>{{song.ar_name}} · {{getQualityName(downloadSong.level)}} {{downloadSize}}</small></div>
                  </div>
                  <button :disabled="changingQuality || !downloadSong.url" @click="downloadOpen=false;emit('download',downloadSong,false)">下载音频</button>
                  <button :disabled="changingQuality || !downloadSong.url" @click="downloadOpen=false;emit('download',downloadSong,true)">下载 ZIP</button>
                  <button :disabled="!lyricFile.content" @click="downloadOpen=false;emit('downloadLyrics',song)">{{ lyricFile.content ? '下载歌词 · '+lyricFile.extension.slice(1).toUpperCase() : '暂无歌词' }}</button>
                </MobileSheet>
              </div>
              <Button v-else-if="canDownload"
                type="primary"
                class="song-download"
                :disabled="changingQuality || !downloadSong.url"
                @click="emit('download', downloadSong)"
              >
                <span v-if="audioState?.kind === 'started'" class="saved-check">✓ 已开始下载</span>
                <template v-else>{{ zipPack ? '下载 ZIP' : '下载音频' }}</template>
              </Button>
              <Button v-if="!mobileLayout || !canDownload" class="lyric-download" aria-label="下载歌词" :disabled="!lyricFile.content" @click="emit('downloadLyrics', song)">{{ lyricState?.kind === 'started' ? '✓ 已开始下载' : lyricFile.content ? '下载歌词' : '暂无歌词可下载' }}<span v-if="lyricFile.content && lyricState?.kind !== 'started'">（{{ lyricFile.extension.slice(1).toUpperCase() }}）</span></Button>
            </div>
            <Alert v-if="qualityNotice" class="quality-notice" type="warning" show-icon role="status"
              :message="qualityNotice">
              <template v-if="qualityRequest?.error" #description>
                <template v-if="qualityFailure.detail">
                  <Button size="small" @click="emit('selectQuality', qualityRequest.level)">重试</Button>
                  <details class="technical-details"><summary>技术详情</summary><pre>{{ qualityFailure.detail }}</pre></details>
                </template>
                <template v-else>{{ qualityRequest.error }}</template>
              </template>
            </Alert>
            <DownloadNotice :state="audioState" @retry="emit('download', downloadSong)" />
            <DownloadNotice :state="lyricState" @retry="emit('downloadLyrics', song)" />
            <p v-if="lyricFile.content && lyricFile.extension === '.txt'" class="download-format-note">这首歌的歌词没有时间轴，将保存为 TXT 文本。</p>
          </section>
        </div>
        <div v-if="queue.length && !mobileLayout" class="mobile-panel-switch" :class="{ 'on-queue': mobilePanel === 'queue' }" role="group" aria-label="详情视图">
          <button type="button" :aria-pressed="mobilePanel === 'lyrics'" @click="mobilePanel = 'lyrics'">歌词</button>
          <button type="button" :aria-pressed="mobilePanel === 'queue'" @click="changePanel('queue')">队列 <small>{{ queue.length }}</small></button>
        </div>
        <section :class="{ 'mobile-panel-hidden': !mobileLayout && queue.length && mobilePanel === 'queue' }" class="listen-lyrics-card" aria-label="歌词">
          <div class="lyrics-heading">
            <div class="eyebrow">LYRICS</div>
            <h3>同步歌词</h3>
          </div>
          <LyricPanel :focus-lyrics="focusLyrics" v-if="!minimized"
            :lyric="song.lyric || ''"
            :translation="song.tlyric || ''"
            :yrc="song.yrc || ''"
            :current-time="currentTime"
            :two-line="lyricTwoLine"
            :ktv-palette="ktvPalette"
            :ktv-color="ktvColor"
            :ktv-end-color="ktvEndColor"
            @seek="onLyricSeek"
          />
        </section>
        <div v-if="props.queue.length && !mobileLayout" ref="queuePane" :class="{ 'mobile-panel-hidden': mobilePanel !== 'queue' }" class="listen-queue" aria-label="播放队列" tabindex="-1" @keydown="keys" @keydown.esc="!$event.defaultPrevented && changePanel('lyrics')">
          <QueueToolbar :playing="!!audioPlayer?.playing" ref="tools" v-model:selection="selection" v-model="queueQuery" :tracks="ordered" :id="song.id" :source="queueSource"
            @locate="locate++" @edit="emit('editQueue',$event)" />
          <QueueRows ref="rows" v-model:selection="selection" :tracks="ordered" :id="song.id" :playing="!!audioPlayer?.playing" :query="queueQuery"
            @select="emit('selectTrack', $event, true)" @toggle="audioPlayer?.togglePlayback()" @edit="emit('editQueue',$event)" />
        <QueueBatch v-model="selection" @edit="emit('editQueue',$event)" />
        </div>
        <details v-if="mobileLayout" :key="song.id" class="file-details">
          <summary>文件信息</summary>
          <div ref="fileSlot"></div>
        </details>
      </section>
    </Card>
  </article>
</template>

<style scoped>
.back-to-tracks.ant-btn { margin-bottom: 8px; padding-inline: 0; }
.quality-notice.ant-alert {
  margin-bottom: 12px;
  border-color: color-mix(in srgb, var(--warn) 30%, var(--border));
  background: color-mix(in srgb, var(--warn) 8%, var(--surface));
}
.quality-notice :deep(.ant-alert-message) { color: var(--text-strong); font-size: 13px; }
.quality-notice :deep(.ant-alert-description) { color: var(--text-2); font-size: 12px; }
.quality-notice :deep(.ant-alert-icon) { color: var(--warn); }
.listen-app-shell {
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(280px, .95fr);
  align-items: stretch;
  gap: 0;
  margin-bottom: 18px;
  padding: 19px 20px;
  border: 1px solid var(--border-2);
  border-radius: 17px;
  color: var(--text);
  background: var(--surface);
  box-shadow: var(--shadow-card);
}
.listen-app-shell.has-queue { grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr); }
.listen-player-card, .listen-lyrics-card, .listen-queue { min-width: 0; border: 0; border-radius: 0; background: transparent; }
.listen-player-card { display: grid; align-content: start; gap: 16px; padding: 4px 20px 5px 2px; }
.listen-player-card .audio-player { min-width: 0; }
.track-details { display: grid; min-width: 0; gap: 10px; padding-top: 13px; border-top: 1px solid var(--border-2); }
.track-details-heading { display: flex; min-height: 28px; align-items: center; justify-content: space-between; gap: 12px; }
.track-details-heading .eyebrow { margin: 0; }
.track-details .song-metadata :deep(.ant-descriptions-item-label), .track-details .song-metadata :deep(.ant-descriptions-item-content) { padding: 7px 10px; }
.download-specs {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 8px 16px;
  margin: 0;
  padding: 10px 12px;
  border: 1px solid var(--border-2);
  border-radius: 8px;
  background: var(--surface-raised);
}
.download-specs dt { color: var(--text-2); font-size: 11px; }
.download-specs dd { margin: 3px 0 0; color: var(--text-strong); font-size: 13px; font-weight: 600; }
.download-format-note { margin: 0; color: var(--text-2); font-size: 12px; }
.detail-quality { display: grid; gap: 4px; width: 136px; max-width: 100%; --quality-select-height: 32px; }
.player-section .song-download { min-width: 8.5em; }
.saved-check { display:inline-block; animation:confirm-pop .28s var(--spring) }
.player-section .transfer-active:disabled {
  position: relative;
  overflow: hidden;
  cursor: progress;
  opacity: 1;
}
.transfer-fill {
  position: absolute;
  inset: 0;
  background: currentColor;
  opacity: .12;
  transform-origin: left;
  transition: transform .25s ease-out;
}
.transfer-label { position: relative; display: inline-flex; align-items: center; gap: 6px; vertical-align: middle; }
.transfer-label svg { overflow: visible; }
@keyframes transfer-drop {
  0% { transform: translateY(-4px); opacity: 0; }
  25% { opacity: 1; }
  65% { transform: translateY(2px); opacity: 1; }
  90%, 100% { transform: translateY(3px); opacity: 0; }
}
.transfer-arrow { animation: transfer-drop 1.15s ease-in-out infinite; }
.player-section .lyric-download:disabled { color: var(--text-2); background: var(--surface); border-color: var(--border-2); box-shadow: none; }
.detail-quality label { font-size: 12px; color: var(--text-2); }

.player-section { display: flex; align-items: end; flex-wrap: wrap; gap: 8px; }
.listen-lyrics-card { display: flex; min-height: 100%; flex-direction: column; padding: 4px 18px; border-left: 1px solid var(--border-2); }
.lyrics-heading { margin: 1px 0 10px; }
.lyrics-heading .eyebrow { margin: 0 0 4px; }
.lyrics-heading h3 { margin: 0; color: var(--text-strong); font-size: 16px; font-weight: 650; }
.listen-lyrics-card :deep(.lyric-panel) { flex: 1; max-height: 520px; min-height: 320px; padding: 28px 12px; border: 0; background: transparent; }
.listen-queue { max-height: 430px; overflow-y: auto; padding: 4px 0 4px 15px; border-left: 1px solid var(--border-2); }
  .mobile-panel-switch { position:relative; display: flex; border-bottom: 1px solid var(--border-2); }
  .mobile-panel-switch button { transition:color .18s; position: relative; flex: 1; min-height: 44px; border: 0; background: transparent; color: var(--text-2); font: inherit; cursor: pointer; }
  .mobile-panel-switch button[aria-pressed="true"] { color: var(--text-strong); font-weight: 650; }
  .mobile-panel-switch small { color: var(--text-2); font-weight: 400; }
  .mobile-panel-switch::after { content:""; position:absolute; bottom:0; left:0; width:50%; height:3px; pointer-events:none; background:linear-gradient(var(--primary),var(--primary)) center/24px 100% no-repeat; transition:transform .26s var(--glide) }
  .mobile-panel-switch.on-queue::after { transform:translateX(100%) }
  .listen-app-shell .mobile-panel-hidden { display: none; }
  .has-queue .lyrics-heading { display:none; }

@media (min-width: 801px) {
  .listen-player-card { align-content: center; gap: 22px; padding: 12px 26px 12px 4px; }
  .listen-lyrics-card { min-height: 0; }
  .listen-lyrics-card :deep(.lyric-panel) { min-height: 0; max-height: none; flex: 1 1 0; }
  .listen-app-shell { min-height: clamp(456px, 57vh, 560px); }
  .has-queue { grid-template-rows: auto minmax(0, 1fr); }
  .player-section { gap: 10px; }
  .detail-quality { --quality-select-height: 38px; }
  .player-section > .ant-btn { min-height: 38px; }
  .has-queue .listen-player-card { grid-row: 1 / 3; }
  .has-queue .mobile-panel-switch { grid-column: 2; margin: 0 0 10px 16px; }
  .has-queue .listen-lyrics-card, .has-queue .listen-queue { grid-column: 2; grid-row: 2; min-height: 0; }
  .has-queue .mobile-panel-hidden { display:flex; visibility:hidden; pointer-events:none; }
  .has-queue .listen-queue.mobile-panel-hidden { display:block; }
  .has-queue .listen-queue { max-height: min(520px, 66vh); overscroll-behavior: contain; }
}
@media (max-width: 800px) {
  .listen-app-shell, .listen-app-shell.has-queue { grid-template-columns: 1fr; }
  .listen-queue { grid-column: auto; display: block; max-height: 230px; }
  .listen-player-card { padding: 4px 2px 16px; }
  .listen-lyrics-card { min-height: 390px; padding: 16px 2px; border-top: 1px solid var(--border-2); border-left: 0; }
  .listen-queue { border-top: 1px solid var(--border-2); }
  .listen-lyrics-card :deep(.lyric-panel) { min-height: 300px; }
  .listen-lyrics-card:has(.lyric-line) { height: clamp(300px, 60svh, 520px); min-height: 0; }
  .listen-lyrics-card:has(.lyric-line) :deep(.lyric-panel) { min-height: 0; }
  .listen-lyrics-card:has(.return-to-line) { padding-bottom: calc(28px + env(safe-area-inset-bottom)); }
}
@media (max-width: 560px) {
  .listen-app-shell { padding: 14px; }
  .listen-player-card, .listen-lyrics-card { padding-inline: 0; }
  .listen-queue { max-height: 230px; }
}

@media (max-width: 800px) {
  .track-details .player-section { order: -1; display: grid; grid-template-columns: minmax(0,1fr) auto; align-items: end; margin-bottom: 6px; }
  .detail-quality { width: 100%; --quality-select-height: 44px; }
  .player-section .song-download { min-height: 44px; padding-inline: 18px; }
  .player-section > :nth-child(n+3) { grid-column: 1 / -1; justify-self: start; width: auto; }
}
@media (min-width: 801px) {
  .track-details .player-section { grid-row: 1; }
  .track-details .file-specs { order: 2; }
  .file-specs summary { cursor: pointer; color: var(--text-2); padding: 8px 0; font-size: 13px; }
  .file-specs summary small { margin-left: 8px; }
  .song-result .back-to-tracks { background: transparent; border: 0; color: var(--text-2); box-shadow: none; }
}

.file-strip { display:flex; flex-wrap:wrap; gap:8px 24px; font-size:13px; color:var(--text-3); padding:10px 0; overflow-wrap:anywhere; }
.file-strip b { color:var(--text-2); font-weight:500; margin-left:6px; }
.downloads { position:relative; }
.choices { position:absolute; z-index:8; right:0; bottom:calc(100% + 6px); display:grid; min-width:160px; background:var(--surface-raised); border:1px solid var(--border); border-radius:14px; padding:5px; box-shadow:var(--shadow-drop); }
.choices button { color:var(--text-strong); font-size:14px; text-align:left; border:0; border-radius:9px; background:none; padding:12px; }
.choices button:enabled:hover { background:var(--primary-a10); }
.choices button:disabled { opacity:.55; }
@media(max-width:800px) {
  .listen-queue { display:none; }
  .track-details .player-section { margin-block:0; }
  .listen-player-card { padding-bottom:6px; }
  .listen-lyrics-card { padding-top:6px; }
}
@media(min-width:801px) { .listen-queue { scroll-padding-top:98px; mask-image:linear-gradient(#000 calc(100% - 7px),transparent); } }
.save-summary { display:flex; align-items:center; gap:14px; padding-bottom:10px; overflow-wrap:anywhere }
.save-summary img { width:60px; height:60px; border-radius:12px; object-fit:cover }
.save-summary small { display:block; color:var(--text-2); margin-top:4px }
@media(max-width:800px) {
  .listen-lyrics-card :deep(.lyric-panel) { mask-image:linear-gradient(transparent,#000 6%,#000 94%,transparent) }
}
</style>
