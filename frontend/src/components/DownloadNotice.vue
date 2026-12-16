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
    <progress max="100" :value="state.progress.percent" :aria-label="state.progress.label" />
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
.download-progress progress { grid-column: 1 / -1; width: 100%; height: 7px; accent-color: var(--accent); }
</style>
