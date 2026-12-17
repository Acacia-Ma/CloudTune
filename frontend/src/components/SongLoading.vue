<script setup lang="ts">
import { onMounted, ref } from 'vue'
import type { Track } from '../types/music'
import { albumCovers, defaultSleeve } from '../utils/albumCover'
import { getQualityName } from '../utils/quality'
import { motionEnabled } from '../utils/motion'
import VinylDisc from './VinylDisc.vue'

const props = defineProps<{track: Track; quality: string; origin?: DOMRect; withBack: boolean}>()
const sleeve = ref<HTMLImageElement>()
const choices = albumCovers(props.track.picUrl)
const cover = ref(choices.shift()?.preview || defaultSleeve)
function nextCover() { cover.value = choices.shift()?.preview || defaultSleeve }

onMounted(() => {
  const image = sleeve.value
  if (!image) return
  const origin = props.origin
  const bounds = image.getBoundingClientRect()
  if (bounds.top < 0 || bounds.bottom > innerHeight) {
    image.closest('.song-loading')?.scrollIntoView?.({block:'center', behavior:'instant'})
  }
  if (!motionEnabled() || !image.animate || !origin?.width || origin.bottom <= 0 || origin.top >= innerHeight) return
  const target = image.getBoundingClientRect()
  if (!target.width) return
  const dx = origin.left - target.left, dy = origin.top - target.top
  image.animate([
    { transform:'translate(' + dx + 'px,' + dy + 'px) scale(' + origin.width / target.width + ')' },
    { transform:'none' },
  ], {duration:innerWidth <= 800 ? 240 : 320, easing:'cubic-bezier(.2,.72,.24,1)'})
})
</script>

<template>
  <section class="song-loading" :class="{ 'with-back':withBack }" role="status" aria-busy="true">
    <div class="loading-shell">
      <div class="loading-player">
        <div class="loading-art" aria-hidden="true">
          <VinylDisc :artwork="cover" :playing="true" />
          <img ref="sleeve" class="loading-sleeve" :src="cover" @error="nextCover" alt="" referrerpolicy="no-referrer">
        </div>
        <div class="loading-copy">
          <h2>{{ track.name }}</h2>
          <p>{{ [track.artists || track.artist_string, track.album].filter(Boolean).join(' · ') }}</p>
          <span>正在解析{{ getQualityName(quality) }}…</span>
        </div>
        <div class="loading-line" aria-hidden="true"></div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.song-loading { pointer-events:none; width:100%; }
.with-back { padding-top:40px }
.loading-shell {
  display:grid; place-items:center; padding:clamp(32px,6vh,64px) 24px;
  border:1px solid var(--border-2); border-radius:17px; box-shadow:var(--shadow-card);
  background:radial-gradient(ellipse at 35% 45%,var(--primary-a06),transparent 60%),var(--surface);
}
.loading-player {
  display:grid; grid-template-columns:38% minmax(0,1fr); align-items:center;
  width:min(100%,548px); gap:32px;
}
.loading-art { position:relative; aspect-ratio:1.36; --spin-time:10s }
.loading-art .record {
  position:absolute; height:96%; right:0; top:2%;
  animation:release-disc .52s .12s var(--glide) backwards;
}
.loading-sleeve {
  position:absolute; inset:0 auto 0 0; height:100%; aspect-ratio:1; object-fit:cover;
  border-radius:8px; box-shadow:0 9px 20px -5px #0005,3px 0 6px #0003;
  transform-origin:top left; background:var(--surface-raised);
}
.loading-copy { min-width:0; animation:reveal-copy .24s var(--glide) backwards }
.loading-copy h2,.loading-copy p { margin:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
.loading-copy h2 { color:var(--text-strong); font-size:24px; font-weight:700 }
.loading-copy p { margin-top:6px; color:var(--text-2); font-size:14px }
.loading-copy span { display:block; margin-top:20px; font-size:13px; color:var(--primary) }
.loading-line { grid-column:1/-1; height:4px; border-radius:6px; background:var(--track); overflow:hidden }
.loading-line::after {
  content:''; display:block; width:45%; height:100%; border-radius:inherit;
  background:linear-gradient(90deg,transparent,var(--primary),transparent);
  animation:resolve-song 1.45s ease-in-out infinite;
}
@keyframes release-disc { from { translate:-39.58% 0; opacity:0 } 28% { opacity:1 } }
@keyframes reveal-copy { from { opacity:0; translate:0 5px } }
@keyframes resolve-song { from { transform:translateX(-100%) } to { transform:translateX(225%) } }
@media(max-width:800px) {
  .loading-shell { padding:28px 16px }
  .loading-player { grid-template-columns:clamp(92px,29vw,118px) minmax(0,1fr); gap:22px 14px }
  .loading-copy h2 { font-size:18px }
  .loading-copy p,.loading-copy span { font-size:12px }
  .loading-copy span { margin-top:10px }
}
</style>
