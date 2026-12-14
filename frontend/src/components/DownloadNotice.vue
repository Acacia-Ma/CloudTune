<script setup lang="ts">
import { Alert, Button } from 'ant-design-vue'

export interface DownloadState {
  kind: 'pending' | 'started' | 'fallback' | 'error'
  title?: string
  detail?: string
}
defineProps<{ state?: DownloadState }>()
defineEmits<{ retry: [] }>()
</script>

<template>
  <Alert v-if="state?.kind === 'fallback' || state?.kind === 'error'" class="feedback-alert download-notice"
    :type="state.kind === 'error' ? 'error' : 'warning'" :message="state.title" show-icon>
    <template v-if="state.kind === 'error'" #description>
      <Button size="small" @click="$emit('retry')">重试</Button>
      <details v-if="state.detail" class="technical-details"><summary>技术详情</summary><pre>{{ state.detail }}</pre></details>
    </template>
  </Alert>
</template>

<style scoped>
.download-notice { grid-column: 1 / -1; width: 100%; margin: 5px 0; overflow-wrap: anywhere; }
</style>
