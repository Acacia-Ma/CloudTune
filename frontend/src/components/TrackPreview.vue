<script setup lang="ts">
import type { Track } from '../types/music'
defineProps<{track:Track; label:string}>()
</script>
<template>
  <span class="song-preview" aria-hidden="true">
    <img v-if="track.picUrl" :src="track.picUrl" loading="lazy" referrerpolicy="no-referrer" alt="">
    <span><b>{{ track.name }}</b><small>{{ label }} · {{ track.artists || track.artist_string || '未知歌手' }}</small></span>
  </span>
</template>
<style scoped>
.song-preview { display:none; }
@media (hover:hover) and (min-width:901px) {
  .step-button:is(:hover,:focus-visible) .song-preview {
    position:absolute; z-index:5; pointer-events:none; bottom:calc(100% + 12px); left:50%; translate:-50% 0;
    display:flex; align-items:center; gap:10px; padding:10px 13px; width:max-content; max-width:234px;
    background:var(--surface-raised); color:var(--text-strong); border:1px solid var(--border); border-radius:13px;
    box-shadow:var(--shadow-drop); text-align:left; font-size:13px; line-height:1.55;
  }
  .folded .step-button:is(:hover,:focus-visible) .song-preview { display:none; }
  .song-preview img { width:38px; height:38px; border-radius:7px; object-fit:cover; }
  .song-preview span { min-width:0; }
  .song-preview :is(b,small) { display:block; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .song-preview small { color:var(--text-2); }
}
</style>
