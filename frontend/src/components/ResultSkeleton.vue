<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { WorkMode } from './SearchWorkbench.vue'

defineProps<{ mode: WorkMode }>()

const ready = ref(false)
let timer: number
onMounted(() => { timer = window.setTimeout(() => { ready.value = true }, 120) })
onBeforeUnmount(() => clearTimeout(timer))

const metadataCells = Array.from({ length: 6 }, (_, index) => index)
const chartCards = Array.from({ length: 8 }, (_, index) => index)
const trackRows = Array.from({ length: 4 }, (_, index) => index)
</script>

<template>
  <section :hidden="!ready" class="result-skeleton" :class="`result-skeleton--${mode}`" role="status" aria-label="正在加载结果" aria-busy="true">
    <div v-if="mode === 'single'" class="skeleton-card">
      <div class="skeleton-head" aria-hidden="true">
        <span class="skeleton-block skeleton-cover" />
        <div class="skeleton-copy">
          <span class="skeleton-block skeleton-line skeleton-line-lg" style="width: 38%" />
          <span class="skeleton-block skeleton-line" style="width: 58%" />
        </div>
      </div>
      <div class="skeleton-metadata" aria-hidden="true">
        <div v-for="cell in metadataCells" :key="cell" class="skeleton-cell">
          <span class="skeleton-block skeleton-line" style="width: 44%" />
          <span class="skeleton-block skeleton-line" style="width: 76%" />
        </div>
      </div>
      <div class="skeleton-player" aria-hidden="true">
        <span class="skeleton-block skeleton-player-cover" />
        <div class="skeleton-player-copy">
          <span class="skeleton-block skeleton-line" style="width: 30%" />
          <span class="skeleton-block skeleton-wave" />
          <span class="skeleton-block skeleton-line" style="width: 55%" />
        </div>
      </div>
      <div class="skeleton-actions" aria-hidden="true">
        <span class="skeleton-block skeleton-action" style="width: 160px" />
        <span class="skeleton-block skeleton-action" style="width: 140px" />
      </div>
    </div>

    <div v-else-if="mode === 'search'" class="search-loading-state" aria-busy="true">
      <div class="search-loader-heading">
        <div class="search-loader-orbit" aria-hidden="true">
          <span class="search-loader-ring" />
          <span class="search-loader-core"><span class="search-loader-glint" /></span>
        </div>
        <div>
          <strong>正在搜索音乐</strong>
          <span>正在为你整理歌曲、歌手和专辑结果</span>
        </div>
        <div class="search-loader-bars" aria-hidden="true">
          <i /><i /><i /><i /><i /><i /><i />
        </div>
      </div>
      <div class="search-skeleton-list" aria-hidden="true">
        <div v-for="row in trackRows" :key="row" class="search-skeleton-row">
          <span class="skeleton-block search-skeleton-cover" />
          <div class="skeleton-track-copy">
            <span class="skeleton-block skeleton-line" :style="{ width: `${42 + row * 5}%` }" />
            <span class="skeleton-block skeleton-line" :style="{ width: `${58 - row * 3}%` }" />
          </div>
          <span class="skeleton-block search-skeleton-action" />
          <span class="skeleton-block search-skeleton-action" />
        </div>
      </div>
    </div>

    <div v-else-if="mode === 'toplist'" class="skeleton-row-card">
      <div class="skeleton-chart-grid" aria-hidden="true">
        <div v-for="card in chartCards" :key="card" class="skeleton-chart-card">
          <span class="skeleton-block skeleton-chart-cover" />
          <span class="skeleton-block skeleton-line" style="width: 70%" />
        </div>
      </div>
    </div>

    <div v-else class="skeleton-row-card">
      <div class="skeleton-list-head" aria-hidden="true">
        <span class="skeleton-block skeleton-list-cover" />
        <div class="skeleton-copy">
          <span class="skeleton-block skeleton-line skeleton-line-lg" style="width: 30%" />
          <span class="skeleton-block skeleton-line" style="width: 45%" />
        </div>
      </div>
      <div v-for="row in trackRows" :key="row" class="skeleton-track-row" aria-hidden="true">
        <span class="skeleton-block skeleton-track-cover" />
        <div class="skeleton-track-copy">
          <span class="skeleton-block skeleton-line" style="width: 42%" />
          <span class="skeleton-block skeleton-line" style="width: 64%" />
        </div>
        <span class="skeleton-block skeleton-track-action" />
        <span class="skeleton-block skeleton-track-action" />
      </div>
    </div>
  </section>
</template>

<style scoped>
.result-skeleton[hidden] { display:none }
.result-skeleton { width: 100%; margin-top: 26px; pointer-events: none; animation: skeleton-enter .19s ease backwards; }
.search-loading-state { display: grid; gap: 18px; min-height: 260px; padding: 26px 24px; border: 1px solid var(--border-2); border-radius: var(--radius); background: var(--card-2); }
.search-loader-heading { display: grid; grid-template-columns: 72px minmax(0, 1fr) auto; align-items: center; gap: 16px; max-width: 560px; width: 100%; margin: 0 auto; }
.search-loader-heading strong, .search-loader-heading > div:nth-child(2) > span { display: block; }
.search-loader-heading strong { color: var(--text-strong); font-size: 15px; font-weight: 650; }
.search-loader-heading > div:nth-child(2) > span { margin-top: 5px; color: var(--text-2); font-size: 12px; }
.search-loader-orbit { position: relative; width: 72px; height: 72px; margin-bottom: 4px; }
.search-loader-ring { position: absolute; inset: 7px; border: 2px solid var(--primary-a15); border-top-color: var(--primary); border-right-color: var(--primary); border-radius: 50%; animation: search-loader-spin 1.15s cubic-bezier(.55,.1,.35,.9) infinite; }
.search-loader-core { position: absolute; top: 23px; left: 23px; display: grid; width: 26px; height: 26px; place-items: center; border: 1px solid var(--primary-a25); border-radius: 9px; background: var(--primary-a10); box-shadow: 0 0 22px var(--primary-glow); transform: rotate(45deg); animation: search-loader-pulse 1.4s ease-in-out infinite; }
.search-loader-glint { width: 8px; height: 8px; border-radius: 50%; background: var(--primary); box-shadow: 0 0 10px var(--primary); }
.search-loader-bars { display: flex; align-items: end; gap: 4px; height: 24px; margin-top: 7px; }
.search-loader-bars i { width: 4px; height: 7px; border-radius: 4px; background: linear-gradient(to top, var(--primary), color-mix(in srgb, var(--primary) 38%, #fff)); opacity: .55; animation: search-loader-wave .9s ease-in-out infinite; }
.search-loader-bars i:nth-child(2) { animation-delay: .1s; }
.search-loader-bars i:nth-child(3) { animation-delay: .2s; }
.search-loader-bars i:nth-child(4) { animation-delay: .3s; }
.search-loader-bars i:nth-child(5) { animation-delay: .4s; }
.search-loader-bars i:nth-child(6) { animation-delay: .5s; }
.search-loader-bars i:nth-child(7) { animation-delay: .6s; }
.search-skeleton-list { display: grid; gap: 0; padding: 4px 2px; border-top: 1px solid var(--border-2); }
.search-skeleton-row { display: flex; align-items: center; gap: 13px; min-height: 58px; padding: 10px 4px; border-bottom: 1px solid var(--border-2); }
.search-skeleton-row:last-child { border-bottom: 0; }
.search-skeleton-cover { width: 42px; height: 42px; flex: 0 0 42px; border-radius: 8px; }
.search-skeleton-action { width: 52px; height: 30px; flex: 0 0 52px; border-radius: 7px; }
.skeleton-card, .skeleton-row-card { padding: 22px 24px; border: 1px solid var(--border-2); border-radius: var(--radius); background: var(--card-2); }
.skeleton-head, .skeleton-list-head { display: flex; align-items: center; gap: 16px; margin-bottom: 20px; }
.skeleton-cover { width: 86px; height: 86px; flex: 0 0 86px; border-radius: 12px; }
.skeleton-copy, .skeleton-player-copy, .skeleton-track-copy { display: flex; min-width: 0; flex: 1; flex-direction: column; gap: 9px; }
.skeleton-line { display: block; width: 100%; height: 11px; border-radius: 6px; }
.skeleton-line-lg { height: 17px; }
.skeleton-metadata { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin-bottom: 14px; }
.skeleton-cell { display: grid; gap: 8px; min-width: 0; padding: 12px 14px; border: 1px solid var(--border-2); border-radius: var(--radius-sm); background: var(--card-solid); }
.skeleton-player { display: flex; align-items: center; gap: 14px; margin-bottom: 13px; padding: 13px 15px; border: 1px solid var(--border-2); border-radius: var(--radius-sm); background: var(--card-solid); }
.skeleton-player-cover { width: 54px; height: 54px; flex: 0 0 54px; border-radius: 9px; }
.skeleton-wave { display: block; width: 100%; height: 6px; border-radius: 4px; }
.skeleton-actions { display: flex; flex-wrap: wrap; gap: 10px; }
.skeleton-action { height: 38px; border-radius: 8px; }
.skeleton-chart-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 12px; }
.skeleton-chart-card { display: grid; justify-items: center; gap: 10px; min-width: 0; padding: 14px 12px; border: 1px solid var(--border-2); border-radius: var(--radius-sm); background: var(--card-solid); }
.skeleton-chart-cover { width: 84px; height: 84px; border-radius: 10px; }
.skeleton-list-cover { width: 68px; height: 68px; flex: 0 0 68px; border-radius: 12px; }
.skeleton-track-row { display: flex; align-items: center; gap: 13px; padding: 10px 4px; border-bottom: 1px solid var(--border-2); }
.skeleton-track-row:last-child { border-bottom: 0; }
.skeleton-track-cover { width: 42px; height: 42px; flex: 0 0 42px; border-radius: 8px; }
.skeleton-track-action { width: 52px; height: 30px; flex: 0 0 52px; border-radius: 7px; }
.skeleton-block { position: relative; overflow: hidden; background: var(--track); }
.skeleton-block::after { position: absolute; inset: 0; content: ''; transform: translateX(-100%); background: linear-gradient(90deg, transparent, rgb(255 255 255 / 36%), transparent); animation: skeleton-shimmer 1.5s ease-in-out infinite; }
:global([data-theme='dark']) .skeleton-block::after { background: linear-gradient(90deg, transparent, rgb(255 255 255 / 9%), transparent); }
@keyframes skeleton-shimmer { to { transform: translateX(100%); } }
@keyframes skeleton-enter { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }
@keyframes search-loader-spin { to { transform: rotate(360deg); } }
@keyframes search-loader-pulse { 0%, 100% { transform: rotate(45deg) scale(.92); opacity: .72; } 50% { transform: rotate(45deg) scale(1.08); opacity: 1; } }
@keyframes search-loader-wave { 0%, 100% { height: 7px; opacity: .45; } 50% { height: 18px; opacity: 1; } }
@media (prefers-reduced-motion: reduce) {
  .search-loader-ring { animation: search-loader-spin 1.15s linear infinite !important; }
  .search-loader-core { animation: search-loader-pulse 1.4s ease-in-out infinite !important; }
  .search-loader-bars i, .skeleton-block::after { animation-iteration-count: infinite !important; animation-duration: 1.5s !important; }
}
@media (max-width: 560px) {
  .skeleton-card, .skeleton-row-card { padding: 16px 14px; }
  .skeleton-metadata { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .skeleton-track-row { gap: 8px; }
  .skeleton-track-action:last-child { display: none; }
  .search-loader-heading { grid-template-columns: 58px minmax(0, 1fr); gap: 10px; }
  .search-loader-bars { grid-column: 1 / -1; justify-content: center; margin-top: 0; }
  .search-skeleton-action:last-child { display: none; }
}
</style>
