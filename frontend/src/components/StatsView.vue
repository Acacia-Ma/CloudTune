<script setup lang="ts">
import { computed, ref } from 'vue'
import { Button } from 'ant-design-vue'
import { ArrowLeftOutlined, CopyOutlined, FileTextOutlined, ReloadOutlined } from '@ant-design/icons-vue'
import type { LocalStats, ServerStats } from '../types/music'

const props = defineProps<{
  stats: ServerStats | null
  loading: boolean
  localStats: LocalStats
  error?: string
  lastUpdated?: string | null
}>()

const emit = defineEmits<{
  back: []
  refresh: []
  copyEndpoint: [path: string]
  clearLocal: []
}>()

const rawOpen = ref(false)
const timeline = computed(() => props.stats?.timeline ?? [])
const timelineMax = computed(() => Math.max(1, ...timeline.value.map((bucket) => bucket.c)))
const rawResponse = computed(() => props.stats ? JSON.stringify(props.stats, null, 2) : '')

function timelineHeight(count: number): string {
  return count ? `${Math.max(4, Math.round((count / timelineMax.value) * 100))}%` : '2%'
}

function shareText(share: number): string {
  const percentage = share * 100
  return `${percentage.toFixed(percentage >= 1 ? 1 : 2)}%`
}

function endpointWidth(share: number): string {
  return `${Math.max(0, Math.min(100, share * 100))}%`
}
</script>

<template>
  <section class="stats-view" aria-label="接口请求统计" :aria-busy="loading">
    <header class="stats-topbar">
      <Button aria-label="返回设置" @click="emit('back')">
        <template #icon><ArrowLeftOutlined /></template>
        返回设置
      </Button>
      <div class="stats-topbar-title"><h2>接口请求统计</h2></div>
      <div class="stats-topbar-ops">
        <Button aria-label="切换原始响应" :aria-expanded="rawOpen" :disabled="!stats" @click="rawOpen = !rawOpen">
          <template #icon><FileTextOutlined /></template>
          原始响应
        </Button>
        <Button aria-label="刷新统计" :loading="loading" @click="emit('refresh')">
          <template #icon><ReloadOutlined /></template>
          刷新
        </Button>
      </div>
    </header>

    <p class="stats-source">
      数据来源：<code>GET /stats</code><span aria-hidden="true"> · </span>每 10 秒自动刷新<span aria-hidden="true"> · </span>
      最近刷新：<time>{{ lastUpdated || '-' }}</time>
    </p>

    <div v-if="error" class="stats-error" role="alert">
      <span>{{ error }}</span>
      <Button size="small" aria-label="重试统计加载" @click="emit('refresh')">重试</Button>
    </div>
    <div v-if="loading && !stats" class="stats-loading" role="status">正在加载统计</div>
    <div v-else-if="!stats" class="stats-empty" role="status">服务端统计不可用</div>

    <template v-if="stats">
      <div class="stats-cards">
        <article class="stats-card"><div class="stats-card-label">总请求数</div><div class="stats-card-num">{{ stats.total }}</div></article>
        <article class="stats-card"><div class="stats-card-label">请求成功率</div><div class="stats-card-num">{{ stats.success_rate }}%</div></article>
        <article class="stats-card"><div class="stats-card-label">总平均耗时</div><div class="stats-card-num">{{ stats.avg_ms }} ms</div></article>
        <article class="stats-card"><div class="stats-card-label">不同端点数</div><div class="stats-card-num">{{ stats.endpoint_count }}</div></article>
        <article class="stats-card"><div class="stats-card-label">最高端点请求数</div><div class="stats-card-num">{{ stats.max_count }}</div></article>
        <article class="stats-card"><div class="stats-card-label">服务运行时长</div><div class="stats-card-num small">{{ stats.uptime }}</div></article>
      </div>

      <p class="stats-meta">服务启动于 {{ stats.started_at }} · 5xx 错误响应累计 {{ stats.errors }} 次</p>

      <div class="stats-detail-head">
        <strong>最近 30 分钟请求分布</strong><span class="stats-sort-hint">按分钟聚合</span>
      </div>
      <div class="timeline-wrap">
        <div v-if="timeline.length" class="timeline-chart" role="img" aria-label="最近 30 分钟请求分布">
          <span
            v-for="bucket in timeline"
            :key="bucket.m"
            class="timeline-bar"
            :class="{ zero: bucket.c === 0 }"
            :style="{ height: timelineHeight(bucket.c) }"
            :aria-label="`${bucket.m}：${bucket.c} 次请求`"
            :title="`${bucket.m} · ${bucket.c} 次`"
          />
        </div>
        <div v-else class="section-empty">暂无请求分布</div>
        <div v-if="timeline.length" class="timeline-axis" aria-hidden="true">
          <span>{{ timeline[0].m }}</span>
          <span>{{ timeline[Math.floor(timeline.length / 2)].m }}</span>
          <span>{{ timeline[timeline.length - 1].m }}</span>
        </div>
      </div>

      <div class="stats-detail-head section-gap">
        <strong>按接口端点明细</strong><span class="stats-sort-hint">按请求数倒序</span>
      </div>
      <div v-if="stats.endpoints.length" class="endpoint-list">
        <article v-for="(endpoint, index) in stats.endpoints" :key="endpoint.path" class="endpoint-row">
          <div class="endpoint-heading">
            <span class="endpoint-rank" :class="{ 'rank-top': index === 0 }">#{{ index + 1 }}</span>
            <strong class="endpoint-name">{{ endpoint.name }}</strong>
            <span class="endpoint-count">{{ endpoint.count }}<small>次 ({{ shareText(endpoint.share) }})</small></span>
          </div>
          <div class="endpoint-address">
            <code class="endpoint-path">{{ endpoint.path }}</code>
            <Button class="copy-endpoint" size="small" :aria-label="`复制端点 ${endpoint.path}`" @click="emit('copyEndpoint', endpoint.path)">
              <template #icon><CopyOutlined /></template>
              复制
            </Button>
          </div>
          <div class="endpoint-progress" role="progressbar" :aria-label="`${endpoint.name} 请求量占比`" :aria-valuemin="0" :aria-valuemax="100" :aria-valuenow="Math.round(Math.max(0, Math.min(1, endpoint.share)) * 100)">
            <span :style="{ width: endpointWidth(endpoint.share) }" />
          </div>
          <div class="endpoint-meta">
            <span>最近活动：<b>{{ endpoint.last || '无记录' }}</b></span>
            <span>平均耗时 <b>{{ endpoint.avg_ms }} ms</b></span>
            <span>错误 <b :class="{ 'endpoint-errors': endpoint.errors > 0 }">{{ endpoint.errors }} 次</b></span>
          </div>
        </article>
      </div>
      <div v-else class="section-empty">暂无请求记录，去解析一首歌试试吧</div>

      <div class="stats-detail-head section-gap">
        <strong>最近请求</strong><span class="stats-sort-hint">实时流水 · 最多 15 条</span>
      </div>
      <div v-if="stats.recent.length" class="recent-list" role="table" aria-label="最近请求">
        <div v-for="(request, index) in stats.recent" :key="`${request.t}-${request.path}-${index}`" class="recent-row" role="row">
          <span class="recent-time" role="cell">{{ request.t }}</span>
          <span class="recent-method" role="cell">{{ request.method }}</span>
          <span class="recent-name" role="cell">{{ request.name }}</span>
          <span class="recent-path" role="cell">{{ request.path }}</span>
          <span class="recent-status" :class="{ bad: request.status >= 500 }" role="cell">{{ request.status }}</span>
          <span class="recent-duration" role="cell">{{ request.ms }} ms</span>
        </div>
      </div>
      <div v-else class="section-empty">暂无请求流水，去解析一首歌试试吧</div>

      <pre v-if="rawOpen && stats" class="raw-response" aria-label="原始统计响应">{{ rawResponse }}</pre>
    </template>

    <p class="local-stats-note">
      服务端统计从本次启动起累计，容器重启后重新计数。
    </p>
    <p class="local-stats-note browser-stats-note">
      本浏览器本地请求计数：<b>{{ localStats.total }}</b> 次
      <Button type="link" aria-label="清除本地统计" @click="emit('clearLocal')">清除本地统计</Button>
    </p>
  </section>
</template>

<style scoped>
.stats-view { width: min(100%, 1080px); margin: 0 auto; color: var(--text); }
.stats-topbar { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; margin-bottom: 7px; }
.stats-topbar-title { flex: 1; min-width: 150px; }
.stats-topbar-title h2 { margin: 0; color: var(--text-strong); font-size: 23px; font-weight: 700; }
.stats-topbar-ops { display: flex; flex-wrap: wrap; gap: 7px; }
.stats-topbar-ops :deep(.ant-btn) { border-radius: 6px; }
.stats-source, .stats-meta { color: var(--text-2); font-size: 12px; }
.stats-source { margin: 0 0 20px; }
.stats-source code { padding: 3px 7px; border: 1px solid var(--border-2); border-radius: 4px; color: var(--primary); background: var(--surface-muted); font-family: ui-monospace, Consolas, monospace; }
.stats-error { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 0 0 16px; padding: 11px 13px; border: 1px solid color-mix(in srgb, var(--danger) 30%, transparent); border-radius: 7px; color: var(--danger); background: color-mix(in srgb, var(--danger) 8%, var(--surface)); }
.stats-loading, .stats-empty, .section-empty { padding: 20px 18px; border: 1px solid var(--border-2); border-radius: 7px; color: var(--text-2); background: var(--surface); text-align: center; }
.stats-cards { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 9px; margin-bottom: 11px; }
.stats-card { min-width: 0; padding: 15px 16px; border: 1px solid var(--border-2); border-radius: 7px; background: var(--surface); }
.stats-card-label { margin-bottom: 7px; color: var(--text-2); font-size: 11px; }
.stats-card-num { overflow-wrap: anywhere; color: var(--primary); font-size: 24px; font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.2; }
.stats-card-num.small { font-size: 17px; }
.stats-meta { margin: 0 0 23px; }
.stats-detail-head { display: flex; align-items: baseline; gap: 10px; margin-bottom: 12px; color: var(--text-strong); font-size: 14px; }
.stats-sort-hint { color: var(--text-2); font-size: 11px; }
.section-gap { margin-top: 23px; }
.timeline-chart { display: flex; align-items: flex-end; gap: 3px; height: 72px; padding: 9px 11px; overflow: hidden; border: 1px solid var(--border-2); border-radius: 7px; background: var(--surface); }
.timeline-bar { flex: 1 1 0; min-width: 2px; min-height: 2px; border-radius: 2px 2px 0 0; background: linear-gradient(180deg, color-mix(in srgb, var(--primary) 78%, var(--accent-green)), var(--primary)); opacity: .9; }
.timeline-bar.zero { background: var(--track); opacity: 1; }
.timeline-axis { display: flex; justify-content: space-between; padding: 5px 10px 0; color: var(--text-2); font-size: 10px; font-variant-numeric: tabular-nums; }
.endpoint-row { margin-bottom: 9px; padding: 13px 15px; border: 1px solid var(--border-2); border-radius: 7px; background: var(--surface); }
.endpoint-heading { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.endpoint-rank { min-width: 32px; padding: 3px 7px; border-radius: 4px; color: var(--text-2); background: var(--surface-muted); text-align: center; font: 700 10px/1.5 ui-monospace, Consolas, monospace; }
.endpoint-rank.rank-top { color: var(--primary); background: var(--primary-a10); }
.endpoint-name { color: var(--text-strong); font-size: 13px; }
.endpoint-count { margin-left: auto; color: var(--primary); font-size: 14px; font-weight: 700; font-variant-numeric: tabular-nums; }
.endpoint-count small { margin-left: 4px; color: var(--text-2); font-size: 10px; font-weight: 400; }
.endpoint-address { display: flex; min-width: 0; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 7px; }
.endpoint-path { max-width: 100%; padding: 3px 7px; border: 1px solid var(--border-2); border-radius: 5px; overflow-wrap: anywhere; color: var(--text-strong); background: var(--surface-muted); font-family: ui-monospace, Consolas, monospace; font-size: 11px; }
.endpoint-progress { height: 5px; margin: 10px 0 9px; overflow: hidden; border-radius: 3px; background: var(--track); }
.endpoint-progress span { display: block; height: 100%; min-width: 2px; border-radius: 3px; background: linear-gradient(90deg, var(--accent-green), var(--primary)); }
.endpoint-meta { display: flex; align-items: center; gap: 8px 14px; flex-wrap: wrap; color: var(--text-2); font-size: 10px; }
.endpoint-meta b { color: var(--text); font-weight: 550; }
.endpoint-meta b.endpoint-errors { color: var(--danger); }
.copy-endpoint.ant-btn { display: inline-flex; height: auto; min-height: 28px; align-items: center; gap: 5px; padding: 3px 7px; border-color: transparent; color: var(--text-2); background: transparent; font-size: 11px; }
.copy-endpoint.ant-btn:hover { border-color: var(--border); color: var(--text-strong); background: var(--surface-muted); }
.copy-endpoint :deep(.anticon + span) { margin-inline-start: 0; }
.recent-list { display: grid; gap: 5px; }
.recent-row { display: grid; grid-template-columns: 72px 56px minmax(60px, .8fr) minmax(120px, 1.4fr) 50px 60px; align-items: center; gap: 8px; min-width: 0; padding: 9px 11px; border: 1px solid var(--border-2); border-radius: 5px; background: var(--surface); font-size: 10px; }
.recent-time, .recent-duration { color: var(--text-2); font-variant-numeric: tabular-nums; }
.recent-method { width: fit-content; padding: 2px 6px; border-radius: 3px; color: var(--accent-green); background: color-mix(in srgb, var(--accent-green) 9%, transparent); font: 700 9px/1.5 ui-monospace, Consolas, monospace; }
.recent-name { overflow: hidden; color: var(--text-strong); text-overflow: ellipsis; white-space: nowrap; }
.recent-path { min-width: 0; overflow: hidden; color: var(--text-2); font-family: ui-monospace, Consolas, monospace; text-overflow: ellipsis; white-space: nowrap; }
.recent-status { justify-self: end; padding: 2px 6px; border-radius: 3px; color: var(--ok); background: color-mix(in srgb, var(--ok) 11%, transparent); font: 700 10px/1.5 ui-monospace, Consolas, monospace; }
.recent-status.bad { color: var(--danger); background: color-mix(in srgb, var(--danger) 10%, transparent); }
.recent-duration { justify-self: end; text-align: right; }
.raw-response { max-height: 320px; margin: 16px 0 0; padding: 13px 14px; overflow: auto; border: 1px solid var(--border-2); border-radius: 6px; color: var(--text-2); background: var(--surface-muted); font-family: ui-monospace, Consolas, monospace; font-size: 11px; line-height: 1.7; white-space: pre; tab-size: 2; }
.local-stats-note { margin: 18px 0 0; color: var(--text-2); font-size: 11px; line-height: 1.8; }
.browser-stats-note { margin-top: 2px; }
.local-stats-note b { color: var(--text); font-weight: 600; }
.local-stats-note :deep(.ant-btn) { height: auto; padding: 0 4px; font-size: inherit; }
@media (max-width: 880px) { .stats-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 620px) {
  .stats-topbar { align-items: flex-start; }
  .stats-topbar-title { order: -1; flex-basis: calc(100% - 150px); }
  .stats-topbar-ops { width: 100%; }
  .stats-topbar-ops :deep(.ant-btn) { flex: 1 1 auto; }
  .stats-cards { gap: 7px; }
  .stats-card { padding: 12px; }
  .stats-card-num { font-size: 21px; }
  .recent-row { grid-template-columns: 1fr auto auto; gap: 7px 9px; padding: 8px 10px; }
  .recent-time { grid-column: 1; }
  .recent-method { grid-column: 2; }
  .recent-status { grid-column: 3; grid-row: 1; }
  .recent-name { grid-column: 1 / 3; grid-row: 2; }
  .recent-path { grid-column: 1 / 3; grid-row: 3; }
  .recent-duration { grid-column: 3; grid-row: 2 / 4; }
  .endpoint-meta { align-items: flex-start; }
}
</style>
