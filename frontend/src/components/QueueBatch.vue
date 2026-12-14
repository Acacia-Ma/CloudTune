<script setup lang="ts">
import type { QueueEdit } from '../utils/playQueue'
const selection = defineModel<string[] | null>({ required:true })
const emit = defineEmits<{ edit:[QueueEdit] }>()
function batch(action:'batchNext'|'batchRemove') {
  if (selection.value?.length) emit('edit', { action, ids:selection.value })
  selection.value = null
}
</script>
<template>
  <div v-if="selection" class="batch-bottom">
      <button :disabled="!selection.length" @click="batch('batchNext')">接下来播放</button>
      <button :disabled="!selection.length" class="remove" @click="batch('batchRemove')">移除 {{ selection.length }} 首</button>
  </div>
</template>
<style scoped>
.batch-bottom { position:sticky; bottom:0; z-index:2; display:flex; gap:8px; padding:10px 4px; background:var(--surface-raised); border-top:1px solid var(--border); }
button { flex:1; border:none; border-radius:9px; background:var(--primary-a10); color:var(--primary); font-size:13px; padding:8px; cursor:pointer; }
button.remove { color:var(--danger); background:color-mix(in srgb,currentColor 9%,transparent); }
button:disabled { opacity:.45; cursor:default; }
button:enabled:hover { box-shadow:inset 0 0 0 1px currentColor; }
</style>
