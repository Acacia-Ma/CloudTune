<script setup lang="ts">
import { useDownloadPermission } from '../utils/downloadPermission'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { Button } from 'ant-design-vue'
import type { WorkMode } from './SearchWorkbench.vue'

type TourPage = 'home' | 'settings' | 'stats'
type TourStep = { target: string | null; title: string; description: string }

const canDownload = useDownloadPermission()
const props = withDefaults(defineProps<{
  open?: boolean
  autoStart?: boolean
  showStartButton?: boolean
  resetKey?: number
  page?: TourPage
  mode?: WorkMode
  resultTarget?: string | null
}>(), {
  open: false,
  autoStart: true,
  showStartButton: false,
  resetKey: 0,
  page: 'home',
  mode: 'single',
  resultTarget: null,
})
const emit = defineEmits<{ 'update:open': [value: boolean]; complete: [] }>()
const welcomeStep: TourStep = {
  target: null,
  title: '欢迎使用 CloudTune',
  description: '极速 · 稳定 · 优雅的在线音乐解析工作台。跟随引导了解当前页面。',
}
const toolbarStep: TourStep = {
  target: '.floating-toolbar',
  title: '快捷操作',
  description: '使用右侧工具栏打开帮助、切换主题、重置页面或进入偏好设置。',
}
const readyStep: TourStep = {
  target: null,
  title: '一切就绪',
  description: '开始使用当前页面的功能，所有偏好都可以在设置中调整。',
}
const active = ref(false)
const index = ref(0)
const steps = computed<TourStep[]>(() => {
  if (props.page === 'settings') {
    return [
      welcomeStep,
      { target: '.settings-view', title: '偏好设置', description: (canDownload ? '本页管理主题、下载方式、歌词播放器和本地隐私选项。' : '本页管理主题、播放、歌词和本地隐私选项。') },
      { target: '.settings-view [aria-labelledby="appearance-heading"]', title: '外观', description: '选择浅色或深色主题，也可以调整界面主题色。' },
      { target: '.settings-view [aria-labelledby="lyrics-heading"]', title: '歌词与播放器', description: '调整歌词格式、KTV 渐变色和系统媒体控制。' },
      toolbarStep,
      readyStep,
    ]
  }

  if (props.page === 'stats') {
    return [
      welcomeStep,
      { target: '.stats-view', title: '统计概览', description: '查看接口请求量、成功率、耗时和最近活动。' },
      { target: '.stats-view .stats-topbar-ops', title: '统计操作', description: '可手动刷新统计或查看原始响应。' },
      toolbarStep,
      readyStep,
    ]
  }

  const homeSteps: TourStep[] = [
    welcomeStep,
    { target: '.mode-menu', title: '解析类型', description: (canDownload ? '选择解析类型，也可以浏览榜单或直接下载。' : '选择解析类型，也可以浏览榜单。') },
  ]

  if (props.mode === 'toplist') {
    homeSteps.push(props.resultTarget
      ? {
          target: props.resultTarget,
          title: props.resultTarget.includes('track-list-card') ? '榜单曲目' : '官方榜单',
          description: props.resultTarget.includes('track-list-card')
            ? (canDownload ? '可在曲目列表中解析单首歌曲或批量下载。' : '可在曲目列表中查看详情或播放歌曲。')
            : '点击榜单卡片查看曲目列表。',
        }
      : { target: '.workbench', title: '官方榜单', description: '榜单加载完成后，点击榜单卡片查看曲目。' })
  } else {
    if (props.mode !== 'search') {
      homeSteps.push({ target: '.quality-field', title: '解析音质', description: '选择要获取的音质；无损及以上需要服务端配置黑胶会员 Cookie。' })
    }
    homeSteps.push({ target: '.query-input', title: '输入内容', description: '智能输入支持歌名、歌手、分享链接和数字 ID。输入数字时可以选择 ID 类型。' })
    if (props.resultTarget) {
      homeSteps.push({ target: props.resultTarget, title: '查看结果', description: (canDownload ? '可在结果列表中查看详情、播放或下载。' : '可在结果列表中查看详情或播放歌曲。') })
    } else {
      homeSteps.push({ target: '.submit-button', title: '开始解析', description: (canDownload ? '提交后可在线试听、下载音乐与歌词，也可以打包 ZIP。' : '提交后可在线试听、查看和保存歌词。') })
    }
    if (props.mode === 'single') {
      homeSteps.push({ target: '.example-block', title: '示例歌曲', description: '点击示例歌曲即可一键解析，快速体验完整流程。' })
    }
  }

  return [...homeSteps, toolbarStep, readyStep]
})
const current = computed(() => steps.value[index.value])
const last = computed(() => index.value === steps.value.length - 1)
const cardStyle = ref<Record<string, string>>({})
let highlighted: Element | null = null
let autoStartTimer: number | undefined

function clearHighlight() {
  highlighted?.classList.remove('tour-spotlight', 'tour-spotlight--static')
  highlighted = null
}

function positionStep() {
  clearHighlight()
  const target = current.value.target ? document.querySelector(current.value.target) : null
  if (!target) {
    cardStyle.value = { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' }
    return
  }
  highlighted = target
  highlighted.classList.add('tour-spotlight')
  const position = window.getComputedStyle(target).position
  if (!position || position === 'static') {
    highlighted.classList.add('tour-spotlight--static')
  }
  let rect = target.getBoundingClientRect()
  if (rect.top < 12 || rect.bottom > window.innerHeight - 12) {
    target.scrollIntoView?.({ block: 'center', behavior: 'auto' })
    rect = target.getBoundingClientRect()
  }
  const width = Math.min(330, window.innerWidth - 24)
  const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12))
  const top = rect.bottom + 14 + 180 < window.innerHeight ? rect.bottom + 14 : Math.max(12, rect.top - 194)
  cardStyle.value = { left: `${left}px`, top: `${top}px` }
}

function updatePosition() { if (active.value) void nextTick(positionStep) }

function start() { clearHighlight(); index.value = 0; active.value = true; emit('update:open', true); void nextTick(positionStep) }
function finish() {
  clearHighlight()
  active.value = false
  localStorage.setItem('ct_tour_done', '1')
  emit('update:open', false)
  emit('complete')
}
function next() { if (last.value) finish(); else { index.value += 1; void nextTick(positionStep) } }
function previous() { if (index.value > 0) index.value -= 1 }
function queueAutoStart() {
  if (!props.autoStart || localStorage.getItem('ct_tour_done')) return
  if (autoStartTimer) window.clearTimeout(autoStartTimer)
  autoStartTimer = window.setTimeout(start, 600)
}
watch(index, () => { if (active.value) void nextTick(positionStep) })
watch(() => [props.page, props.mode, props.resultTarget], () => {
  if (!active.value) return
  index.value = 0
  void nextTick(positionStep)
})
watch(() => props.autoStart, (enabled) => {
  if (enabled) queueAutoStart()
  else if (autoStartTimer) window.clearTimeout(autoStartTimer)
})
watch(() => props.open, (open) => {
  if (open) {
    if (!active.value) index.value = 0
    active.value = true
    void nextTick(positionStep)
  } else { active.value = false; clearHighlight() }
})
watch(() => props.resetKey, () => start())
onMounted(queueAutoStart)
onMounted(() => { window.addEventListener('resize', updatePosition); window.addEventListener('scroll', updatePosition, { passive: true }) })
onUnmounted(() => {
  clearHighlight()
  if (autoStartTimer) window.clearTimeout(autoStartTimer)
  window.removeEventListener('resize', updatePosition)
  window.removeEventListener('scroll', updatePosition)
})
</script>

<template>
  <Button v-if="showStartButton" aria-label="开始帮助引导" @click="start">开始帮助引导</Button>
  <Teleport to="body">
    <div v-if="active" class="tour-backdrop" :class="{ 'tour-backdrop--welcome': !current.target }" role="presentation" />
    <section v-if="active" class="tour-card" :style="cardStyle" role="dialog" aria-modal="true" aria-label="帮助引导">
      <div class="tour-step-num">STEP {{ index + 1 }} / {{ steps.length }}</div>
      <h2>{{ current.title }}</h2><p>{{ current.description }}</p>
      <div class="tour-actions">
        <div class="tour-dots" aria-hidden="true"><span v-for="(_, step) in steps" :key="step" class="tour-dot" :class="{ on: step === index }" /></div>
        <Button class="tour-ghost" @click="finish">跳过</Button>
        <Button v-if="index > 0" class="tour-ghost" aria-label="上一步" @click="previous">上一步</Button>
        <Button type="primary" :aria-label="last ? '完成' : '下一步'" @click="next">{{ last ? '完成' : '下一步' }}</Button>
      </div>
    </section>
  </Teleport>
</template>

<style scoped>
.tour-backdrop { position: fixed; z-index: 990; inset: 0; pointer-events: none; }
.tour-backdrop--welcome { background: rgb(17 24 19 / 38%); }
.tour-card { position: fixed; z-index: 1000; width: min(330px, calc(100vw - 24px)); padding: 19px 20px 15px; border: 1px solid var(--border); border-radius: 8px; color: var(--text); background: var(--surface-raised); box-shadow: var(--shadow-drop); pointer-events: auto; }
.tour-card h2 { margin: 0 0 6px; color: var(--text-strong); font-size: 16px; }
.tour-card p { margin: 0; color: var(--text-2); font-size: 13px; line-height: 1.7; }
.tour-step-num { margin-bottom: 6px; color: var(--primary); font-size: 10px; font-weight: 700; }
.tour-actions { display: flex; align-items: center; gap: 6px; margin-top: 16px; }
.tour-dots { display: flex; align-items: center; flex: 1; gap: 5px; }
.tour-dot { width: 6px; height: 6px; border-radius: 999px; background: var(--track); transition: width .2s, background .2s; }
.tour-dot.on { width: 16px; background: var(--primary); }
.tour-actions :deep(.tour-ghost) { padding-inline: 8px; color: var(--text-2); }
:global(.tour-spotlight) { z-index: 995 !important; outline: 2px solid var(--primary) !important; outline-offset: 5px; box-shadow: 0 0 0 9999px rgba(8, 10, 16, .26) !important; }
:global(.tour-spotlight--static) { position: relative !important; }
:global([data-theme="dark"] .tour-spotlight) { box-shadow: 0 0 0 9999px rgba(0, 0, 0, .48), 0 0 16px var(--primary-glow) !important; }
</style>
