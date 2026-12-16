<script setup lang="ts">
import type { DownloadProgress } from '../api/music'
import { Alert, Button } from 'ant-design-vue'

export interface DownloadState {
  kind: 'pending' | 'started' | 'fallback' | 'error'
  progress?: DownloadProgress
  title?: string
  detail?: string
}
defineProps<{ state?: DownloadState }>()
defineEmits<{ retry: [] }>()
</script>

<template>
  <div v-if="state?.kind === 'pending' && state.progress" class="download-notice download-progress" role="status">
    <span>{{ state.progress.label }}</span>
    <strong v-if="state.progress.percent != null">{{ state.progress.percent }}%</strong>
    <div class="transfer-meter" :class="{ waiting: state.progress.percent == null }">
      <progress max="100" :value="state.progress.percent" :aria-label="state.progress.label" />
      <i aria-hidden="true" :style="state.progress.percent == null ? undefined : { transform: 'scaleX(' + state.progress.percent / 100 + ')' }"></i>
    </div>
    <small v-if="state.progress.speed">{{ state.progress.speed }}</small>
  </div>
  <Alert v-else-if="state?.kind === 'fallback' || state?.kind === 'error'" class="feedback-alert download-notice"
    :type="state.kind === 'error' ? 'error' : 'warning'" :message="state.title" show-icon>
    <template v-if="state.kind === 'error'" #description>
      <Button size="small" @click="$emit('retry')">重试</Button>
      <details v-if="state.detail" class="technical-details"><summary>技术详情</summary><pre>{{ state.detail }}</pre></details>
    </template>
  </Alert>
</template>

<style scoped>
.download-notice { grid-column: 1 / -1; width: 100%; margin: 5px 0; overflow-wrap: anywhere; }
.download-progress { display: grid; grid-template-columns: 1fr auto; gap: 6px; font-size: 13px; font-variant-numeric: tabular-nums; }
.download-progress small { grid-column:1/-1; font-size:12px; color:var(--text-2) }
.transfer-meter { position:relative; grid-column:1/-1; height:6px; border-radius:8px; overflow:hidden; background:var(--border-2) }
.transfer-meter progress { position:absolute; inset:0; opacity:0; pointer-events:none }
.transfer-meter i { display:block; width:100%; height:100%; border-radius:inherit; background:linear-gradient(95deg,var(--primary),#3ec7ad); transform-origin:left; transition:transform .24s var(--glide) }
.transfer-meter.waiting i { width:32%; animation:meter-scan 1.35s ease-in-out infinite }
@media(forced-colors:active) { .transfer-meter i { background:Highlight; forced-color-adjust:none } }
</style>
