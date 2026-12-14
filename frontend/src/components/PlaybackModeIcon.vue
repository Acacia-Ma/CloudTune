<script setup lang="ts">
defineProps<{ mode: 'shuffle' | 'one' | 'all' }>()
</script>

<template>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path v-if="mode === 'shuffle'" d="M3 6h3c4.5 0 7.5 12 12 12h3m-4-4 4 4-4 4M3 18h3c1.3 0 2.5-1 3.6-2.4m4.8-7.2C15.5 7 16.7 6 18 6h3m-4-4 4 4-4 4" />
    <template v-else>
      <path d="M3 11V9a3 3 0 0 1 3-3h15m-3-3 3 3-3 3M21 13v2a3 3 0 0 1-3 3H3m3 3-3-3 3-3" />
      <path v-if="mode === 'one'" class="repeat-one-mark" d="m10.8 10.6 1.7-1.3v5.4" />
    </template>
  </svg>
</template>
