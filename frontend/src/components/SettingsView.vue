<script setup lang="ts">
import { useDownloadPermission } from '../utils/downloadPermission'
import {getQualityName} from '../utils/quality'
import {localChoice} from '../utils/playerPrefs'
import MobileSheet from './MobileSheet.vue'
import { clearLyricOffsets } from '../utils/playerContext'
import { resetPlayerChoices } from '../utils/playerPrefs'
import { usePhone } from '../utils/usePhone'
import { useBack } from '../utils/mobileBack'

import { CustomerServiceOutlined, FileTextOutlined, DownloadOutlined, TagsOutlined, SettingOutlined, InfoCircleOutlined, RightOutlined, ThunderboltOutlined } from '@ant-design/icons-vue'
import { computed, useId, ref, nextTick } from 'vue'
import { themes as themeOptions } from '../utils/appearance'
import { Button, Checkbox, Input, Select, Switch } from 'ant-design-vue'
import { CheckOutlined, BgColorsOutlined } from '@ant-design/icons-vue'
import { ktvColors, ktvPalettes } from '../utils/ktvPalette'
import { formatTrackFilename } from '../utils/downloads'
import QualitySelect from './QualitySelect.vue'
import type { Preferences } from '../types/music'

const canDownload = useDownloadPermission()
const props = defineProps<{ records?: Partial<Record<'search'|'history'|'heard'|'tasks',string[]>>; localCounts?: {search?:number;history?:number;queue:number}; keepPlayback?: boolean; preferences: Preferences }>()
const emit = defineEmits<{
  'update:preferences': [value: Preferences, event?: MouseEvent]
  clearLocal: [key:'search'|'history'|'queue'|'heard'|'tasks']
  back: []
  about: []
  navigateStats: []
  openPrivacy: []
  resetTour: []
}>()
const phone = usePhone(true)
const page = ref('')
const localItems = {
  search:['最近搜索','清除当前账号在本机的搜索关键词。'],
  history:['历史解析','清除当前账号在本机的解析记录。'],
  heard:['最近播放','清除本机的最近播放记录，当前播放和队列会保留。'],
  tasks:['下载记录','移除已完成和待处理的记录，未完成的任务将无法从记录继续。正在下载的任务和已保存的文件会保留。'],
  queue:['队列中的其他歌曲','保留当前歌曲，停止智能续播，不中断播放。'],
  delay:['歌词时间校准','清除此浏览器中所有歌曲的歌词时间偏移，各账号共用。'],
  player:['播放器偏好','恢复此浏览器的时间显示、歌词字号与语言、迷你栏信息、淡入淡出等偏好，各账号共用。']
}
const viewing=ref<keyof typeof localItems>()
function recordsFor(key:keyof typeof localItems){
  if(key!=='delay' && key!=='player' && key!=='queue') return props.records?.[key]
}
const pendingClear=ref<keyof typeof localItems>()
const localStatus=ref('')
function localCount(key:keyof typeof localItems) {
  try {
    if(key==='delay') return Object.keys(localStorage).filter(k=>k.startsWith('ct_lyric_delay:')).length
    if(key==='player') return undefined
    return recordsFor(key)?.length ?? (key==='heard'||key==='tasks'?0:props.localCounts?.[key] ?? 0)
  } catch { return undefined }
}
function confirmClear(){
  const key=pendingClear.value
  if(!key) return
  try {
    if(key==='delay') clearLyricOffsets()
    else if(key==='player') resetPlayerChoices()
    else emit('clearLocal',key)
    localStatus.value=localItems[key][0]+(key==='player'?'已重置':'已清除')
  } catch { localStatus.value='浏览器未允许修改本地存储' }
  pendingClear.value=undefined
}
const haptic=localChoice('haptic',['off','on'] as const)
const canVibrate=typeof navigator.vibrate==='function'
const groups = [
  {key:'appearance',label:'外观与主题',icon:BgColorsOutlined},
  {key:'player',label:'播放偏好',icon:CustomerServiceOutlined},
  {key:'lyrics',label:'歌词与渐变',icon:FileTextOutlined},
  {key:'download',label:'下载与文件',icon:DownloadOutlined},
  {key:'meta',label:'元数据设置',icon:TagsOutlined},
  {key:'gestures',label:'快捷操作',icon:ThunderboltOutlined},
  {key:'local',label:'本机数据',icon:FileTextOutlined},
  {key:'other',label:'管理与隐私',icon:SettingOutlined},
  {key:'advanced',label:'高级设置',icon:SettingOutlined},
  {key:'about',label:'关于本站',icon:InfoCircleOutlined},
].filter(group => canDownload || !['download', 'meta'].includes(group.key))
function visit(key:string) {
  if (key === 'about') return emit('about')
  page.value = key
  nextTick(() => window.scrollTo({top:0}))
}
const qualityInputId = useId()

const colors = [
  { name:'薄荷绿', value:'#76e2b3' }, { name:'冰川蓝', value:'#83b4ff' },
  { name:'薰衣紫', value:'#b49aff' }, { name:'樱花粉', value:'#f29ab2' },
  { name:'琥珀橙', value:'#ffb574' }, { name:'月光白', value:'#e8eaf0' },
]
const accentName = computed(() => colors.find(item => item.value === props.preferences.color)?.name
  || props.preferences.color.toUpperCase() || '跟随主题')
const metaFields = [
  { label: '歌曲名', value: 'name' }, { label: '歌手', value: 'artist' },
  { label: '专辑', value: 'album' }, { label: '封面', value: 'cover' },
  { label: '歌词', value: 'lyric' }, { label: '发行日期', value: 'date' },
]
const filenameOptions = [
  { value: 'server', label: '服务端默认' },
  { value: 'name', label: '仅歌曲名' },
  { value: 'artist-name', label: '歌手 - 歌曲名' },
  { value: 'name-artist', label: '歌曲名 - 歌手' },
]
const exampleTrack = { id: '1335942780', name: '九万字', artists: '黄诗扶' }
const filenamePreview = computed(() => props.preferences.filename === 'server'
  ? `${exampleTrack.name} [lossless].flac`
  : formatTrackFilename(exampleTrack, 'audio/flac', props.preferences.filename))
const fieldsDisabled = computed(() => !props.preferences.metadata && !props.preferences.batchMeta)

const ktvPaletteOptions = [...ktvPalettes, { key: 'custom', label: '自定义' }] as const
const selectedFields = computed({
  get: () => props.preferences.metaFields,
  set: (metaFields: string[]) => update({ metaFields }),
})

function update(change: Partial<Preferences>) {
  emit('update:preferences', { ...props.preferences, ...change })
}

function followSystem(enabled: boolean, event?: Event) {
  emit('update:preferences', { ...props.preferences, theme: enabled ? 'system' : window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ? 'dark' : 'light' }, event instanceof MouseEvent ? event : undefined)
}

function ktvGradientStyle(key: string) {
  const { start, end } = ktvColors(key, props.preferences.ktvColor, props.preferences.ktvEndColor)
  return { backgroundImage: `linear-gradient(90deg, ${start}, ${end})` }
}

function selectKtvPalette(key: string) {
  update({ ktvPalette: key })
}

useBack(()=>!!page.value,()=>visit(''),40)
</script>

<template>
  <section class="settings-view" aria-label="偏好设置">
    <div class="settings-heading">
      <Button v-if="phone && page" @click="visit('')">‹ 偏好设置</Button>
      <Button v-else aria-label="返回主页面" @click="emit('back')">返回主页面</Button>
      <div><h2>{{ phone && page ? groups.find(g => g.key===page)?.label : '偏好设置' }}</h2><p>所有配置仅保存在本地</p></div>
    </div>

    <nav v-if="phone && !page" class="index" aria-label="设置分类">
      <button v-for="g in groups" :key="g.key" @click="visit(g.key)">
        <component :is="g.icon"/>{{ g.label }}
        <small v-if="g.key==='appearance'">{{ themeOptions.find(t=>t.value===preferences.theme)?.label || '跟随系统' }}</small>
        <small v-else-if="g.key==='player'">{{getQualityName(preferences.quality)}}</small>
        <small v-else-if="g.key==='lyrics'">{{preferences.lyricTwoLine?'双行':'单行'}} · {{preferences.lyricFormat.toUpperCase()}}</small>
        <small v-else-if="g.key==='download'">{{preferences.batchZip?'批量 ZIP':'逐首下载'}}</small>
        <small v-else-if="g.key==='meta'">{{fieldsDisabled?'未写入':preferences.metaFields.length+' 个字段'}}</small>
        <small v-else-if="g.key==='advanced'">{{preferences.debug?'调试中':''}}</small>
        <RightOutlined/>
      </button>
    </nav>
    <section v-if="phone && page==='gestures'" class="settings-group">
      <label v-if="canVibrate" class="settings-row">长按振动反馈<Switch aria-label="长按振动反馈" :checked="haptic==='on'" @change="haptic=$event?'on':'off'"/></label>
      <p>上滑迷你播放器打开沉浸播放，下滑封面收起。轻点空白区域隐藏或显示控制栏。</p>
      <p>左右滑动迷你播放器的歌曲信息，可以切换歌曲。长按可打开更多操作。</p>
      <p>向上拖动队列顶部的短线展开，向下拖动关闭。</p>
      <p>左滑歌曲可移除，长按后拖动可排序。搜索或批量管理时暂停拖动排序。</p>
      <p>沉浸播放时，轻点封面切换唱片和歌词。展开歌词后，点任意一句可跳转。</p>
    </section>
    <section v-if="!phone || page==='appearance'" class="settings-group" aria-labelledby="appearance-heading">
      <h3 id="appearance-heading" class="appearance-heading">外观
        <label>跟随系统 <Switch aria-label="跟随系统" :checked="preferences.theme === 'system'" @change="(checked, event) => followSystem(!!checked, event)" /></label>
      </h3>
      <div class="theme-picker">
        <div class="theme-options" role="group" aria-label="主题模式">
          <Button v-for="option in themeOptions" :key="option.value" type="text" class="theme-option"
            :aria-pressed="preferences.theme === option.value" @click="emit('update:preferences', { ...preferences, theme: option.value }, $event)">
            <span class="theme-preview" aria-hidden="true">
              <span class="scene" :data-palette="option.value">
                <span class="sample-player">
                  <i class="sample-disc vinyl-disc"></i>
                  <i class="sample-info"></i>
                  <i class="sample-play"></i>
                  <i class="sample-progress"></i>
                </span>
              </span>
            </span>
            <span class="theme-caption">{{ option.label }}<CheckOutlined v-if="preferences.theme === option.value" class="theme-selected" aria-hidden="true" /></span>
          </Button>
        </div>
      </div>
      <div class="settings-row">
        <span>界面动效<small>主题水波、页面切换与播放器动画</small></span>
        <Select aria-label="界面动效" class="settings-select" popup-class-name="settings-menu" :value="preferences.motion || 'system'"
          :options="[{value:'system',label:'跟随系统'},{value:'full',label:'完整动效'},
            {value:'simple',label:'简约动效'},{value:'off',label:'关闭动效'}]"
          @change="update({ motion: $event as Preferences['motion'] })" />
      </div>
      <div class="settings-row accent-row">
        <span>强调色 <small>{{ accentName }}</small></span>
        <div class="theme-swatches" role="group" aria-label="强调色">
          <Button type="text" shape="circle" class="theme-default-swatch" title="跟随主题配色"
            aria-label="跟随主题配色" :aria-pressed="!preferences.color" @click="update({ color: '' })" />
          <Button v-for="color in colors" :key="color.value" type="text" shape="circle" :title="color.name"
            :style="{ backgroundColor: color.value }" :aria-label="color.name" :aria-pressed="preferences.color === color.value"
            @click="update({ color: color.value })" />
          <label class="custom-accent" title="自定义强调色" :class="{custom:accentName.startsWith('#')}" :style="{ '--swatch':preferences.color }">
            <BgColorsOutlined /> 自定义
            <input type="color" aria-label="自定义强调色" :value="preferences.color || '#76e2b3'"
              @input="update({ color: ($event.target as HTMLInputElement).value })">
          </label>
        </div>
      </div>
    </section>

    <section v-if="canDownload && (!phone || page==='download')" class="settings-group" aria-labelledby="download-heading">
      <h3 id="download-heading">下载配置</h3>
      <div class="settings-row">
        <label for="filename-format">文件命名格式</label>
        <div class="filename-control">
          <Select id="filename-format" class="settings-select" aria-label="文件命名格式" popup-class-name="filename-menu settings-menu"
            :value="preferences.filename" :options="filenameOptions" @update:value="update({ filename: String($event) })" />
          <small class="filename-preview" aria-live="polite">示例：<code>{{ filenamePreview }}</code></small>
        </div>
      </div>
      <label class="settings-row"><span>单曲 ZIP 打包</span><Switch :checked="preferences.zipPack" aria-label="单曲 ZIP 打包" @change="update({ zipPack: $event as boolean })" /></label>
      <label class="settings-row"><span>批量下载 ZIP 打包</span><Switch :checked="preferences.batchZip" aria-label="批量下载 ZIP 打包" @change="update({ batchZip: $event as boolean })" /></label>
    </section>
    <section v-if="canDownload && (!phone || page==='meta')" class="settings-group">
      <h3>元数据设置</h3>
      <label class="settings-row"><span>写入元数据</span><Switch :checked="preferences.metadata" aria-label="写入元数据" @change="update({ metadata: $event as boolean })" /></label>
      <div class="settings-row settings-field-row" :class="{ 'fields-disabled': fieldsDisabled }">
        <span>写入字段</span>
        <Checkbox.Group v-model:value="selectedFields" :options="metaFields" :disabled="fieldsDisabled" aria-label="写入字段" />
      </div>
      <label class="settings-row"><span>批量下载写入元数据</span><Switch :checked="preferences.batchMeta" aria-label="批量下载写入元数据" @change="update({ batchMeta: $event as boolean })" /></label>
    </section>

    <section v-if="!phone || page==='lyrics'" class="settings-group" aria-labelledby="lyrics-heading">
      <h3 id="lyrics-heading">歌词与渐变</h3>
      <div class="settings-row lyric-format-row">
        <span>歌词格式</span>
        <div class="lyric-format-options" role="group" aria-label="歌词格式">
          <Button type="text" :aria-pressed="preferences.lyricFormat === 'lrc'" @click="update({ lyricFormat: 'lrc' })">
            <strong>LRC</strong>
            <small>带时间标签，适合音乐播放器</small>
          </Button>
          <Button type="text" :aria-pressed="preferences.lyricFormat === 'srt'" @click="update({ lyricFormat: 'srt' })">
            <strong>SRT</strong>
            <small>字幕文件，适合视频播放和剪辑</small>
          </Button>
        </div>
      </div>
      <label class="settings-row"><span>翻译歌词分两行显示</span><Switch :checked="preferences.lyricTwoLine" aria-label="翻译歌词分两行显示" @change="update({ lyricTwoLine: $event as boolean })" /></label>
      <label class="settings-row"><span>聚焦歌词<small>开启后仅当前句显示渐变，关闭使用经典 KTV 效果</small></span>
        <Switch :checked="!!preferences.focusLyrics" @change="update({ focusLyrics: $event as boolean })" /></label>
      <div class="settings-row ktv-palette-row">
        <div class="settings-copy"><span>KTV 渐变色</span><small>同步应用于歌词填色和播放波形</small>

        </div>
        <div class="ktv-palette-options" role="group" aria-label="KTV 渐变色">
          <Button v-for="palette in ktvPaletteOptions" :key="palette.key" type="text" class="ktv-palette-option"
            :data-ktv-palette="palette.key" :aria-label="`${palette.label}歌词渐变`" :title="`${palette.label}歌词渐变`"
            :aria-pressed="preferences.ktvPalette === palette.key" @click="selectKtvPalette(palette.key)">
            <span class="ktv-gradient-preview" aria-hidden="true" :style="ktvGradientStyle(palette.key)" />
            <span class="ktv-palette-label">
              {{ palette.label }}
              <CheckOutlined v-if="preferences.ktvPalette === palette.key" aria-hidden="true" />
            </span>
          </Button>
        </div>
      </div>
      <div class="settings-row ktv-preview-row">
        <span>歌词预览</span>
        <div class="ktv-preview-controls">
          <div v-if="preferences.ktvPalette === 'custom'" class="ktv-color-pickers">
            <label>起始色<input type="color" :value="preferences.ktvColor || '#c65d47'" @input="update({ ktvColor: ($event.target as HTMLInputElement).value })" /></label>
            <label>结束色<input type="color" :value="preferences.ktvEndColor" @input="update({ ktvEndColor: ($event.target as HTMLInputElement).value })" /></label>
          </div>
          <strong class="ktv-lyric-sample" :style="ktvGradientStyle(preferences.ktvPalette)">从第一句，唱到最后一句</strong>
        </div>
      </div>
    </section>
    <section v-if="!phone || page==='player'" class="settings-group">
      <h3>播放偏好</h3>
      <div class="settings-row">
        <label :for="qualityInputId">默认音质</label>
        <div class="settings-quality">
          <QualitySelect :input-id="qualityInputId" :value="preferences.quality" @update:value="update({ quality: $event })" />
        </div>
      </div>
      <div class="settings-row"><span>单曲与搜索续播<small>下次开始播放新队列时生效，歌单和专辑保持原顺序</small></span>
        <Select aria-label="续播方式" class="settings-select" popup-class-name="settings-menu" :value="preferences.continuation" :options="[
          { value: 'artist', label: '同歌手热门歌曲' }, { value: 'results', label: '搜索结果顺序' }, { value: 'off', label: '播完当前歌曲停止' }
        ]" @change="update({ continuation: $event as Preferences['continuation'] })" />
      </div>
      <label class="settings-row"><span>自动补充队列<small>仅同歌手续播，剩余 3 首时补充未播放的歌曲</small></span><Switch :checked="preferences.extendRadio" @change="update({ extendRadio: $event as boolean })" /></label>
      <label class="settings-row"><span>下一首预解析<small>播放结束前 18 秒获取下一首的播放地址</small></span><Switch :checked="preferences.prefetchNext" @change="update({ prefetchNext: $event as boolean })" /></label>
      <div class="settings-row"><span>沉浸播放背景</span>
        <Select aria-label="沉浸播放背景" class="settings-select" popup-class-name="settings-menu" :value="preferences.backdrop" :options="[
          { value:'flow', label:'柔和流光' }, { value:'cover', label:'静态封面氛围' }, { value:'theme', label:'跟随界面主题' }, { value:'plain', label:'纯色背景' }
        ]" @change="update({ backdrop: $event as Preferences['backdrop'] })" />
      </div>
      <label class="settings-row"><span>播放失败时尝试标准音质</span><Switch :checked="preferences.autoFallback" @change="update({ autoFallback: $event as boolean })" /></label>
      <label class="settings-row"><span>跳过无法播放的歌曲<small>连续三首失败后停止</small></span><Switch :checked="preferences.autoSkip" @change="update({ autoSkip: $event as boolean })" /></label>
      <label class="settings-row"><span>启用 SMTC</span><Switch :checked="preferences.smtc" aria-label="启用 SMTC" @change="update({ smtc: $event as boolean })" /></label>
    </section>

    <section v-if="phone && page==='local'" class="settings-group">
      <div v-if="phone" class="local-data">
        <template v-for="([label],key) in localItems" :key="key">
          <small v-if="key==='search'">当前账号 · 仅此设备</small>
          <small v-if="key==='delay'">浏览器共用</small>
          <div v-if="key!=='tasks' || canDownload" class="local-row">
            <span>{{label}} <b v-if="key!=='player'">{{localCount(key)}}</b></span>
            <button v-if="recordsFor(key)?.length" @click="viewing=key">查看</button>
            <button v-if="localCount(key)!==0" class="clear" @click="pendingClear=key">{{key==='player'?'重置':'清除'}}</button>
          </div>
        </template>
        <MobileSheet v-if="viewing" :title="localItems[viewing][0]" done @close="viewing=undefined">
          <div v-for="(item,i) in recordsFor(viewing)" :key="i" class="local-record">{{item}}</div>
        </MobileSheet>
        <small role="status">{{localStatus}}</small>
        <MobileSheet v-if="pendingClear" :title="localItems[pendingClear][0]" @close="pendingClear=undefined">
          <p>{{localItems[pendingClear][1]}}</p>
          <Button block danger size="large" @click="confirmClear">{{pendingClear==='player'?'确认重置':'确认清除'}}</Button>
        </MobileSheet>
      </div>
      </section>
    <section v-if="!phone || page==='advanced'" class="settings-group">
      <h3>高级设置</h3>
      <label class="settings-row"><span>启用 Debug 模式</span><Switch :checked="preferences.debug" aria-label="启用 Debug 模式" @change="update({ debug: $event as boolean })" /></label>
      <div v-if="preferences.debug" class="settings-row">
        <label for="debug-api">调试 API 地址</label>
        <Input id="debug-api" aria-label="调试 API 地址" :value="preferences.apiBase" placeholder="http://localhost:3000/" @update:value="update({ apiBase: $event })" />
      </div>
    </section>
    <section v-if="!phone || page==='other'" class="settings-group">
      <h3>管理与隐私</h3>
      <div class="settings-row"><span>数据看板与访问管理</span><a :target="keepPlayback ? '_blank' : undefined" rel="noopener" href="/access/">进入设置中心</a></div>
      <div class="settings-row"><span>统计与隐私</span><div class="settings-actions"><Button @click="emit('navigateStats')">查看统计明细</Button><Button @click="emit('openPrivacy')">管理 Cookie 偏好</Button><Button @click="emit('resetTour')">重新开始引导</Button></div></div>
    </section>
  </section>
</template>

<style scoped>
.settings-view { width: min(100%, 1040px); margin: 0 auto; color: var(--text); }
.settings-heading { display: flex; align-items: center; gap: 16px; margin-bottom: 24px; }
.settings-heading h2 { margin: 0; color: var(--text-strong); font-size: 23px; font-weight: 700; }
.settings-heading p { margin: 4px 0 0; color: var(--text-2); font-size: 12px; }
.settings-group { margin:0 0 18px; padding:clamp(14px,2vw,24px); border:1px solid var(--border-2); border-radius:18px; background:var(--surface); box-shadow:0 5px 22px #00000006; }
.settings-group h3 { margin: 0 0 8px; padding-bottom: 13px; border-bottom: 1px solid var(--border-2); color: var(--text-strong); font-size: 16px; font-weight: 700; }
.settings-row { display: flex; min-height: 48px; align-items: center; justify-content: space-between; gap: 20px; padding: 6px 2px; color: var(--text); font-size: 13px; }
.settings-group .settings-row + .settings-row { border-top: 1px solid var(--border-2); }
.settings-row > span > small { display:block; margin-top:3px; color:var(--text-2); font-size:12px; line-height:1.5; }
.settings-row .settings-select { color:var(--text-strong); }
.settings-select { flex-shrink:0; width:168px; }
.settings-select :deep(.ant-select-selection-item) { color:var(--text-strong); font-weight:500; }
.settings-select :deep(.ant-select-arrow) { color:var(--text-2); }
.settings-select:is(:hover,.ant-select-focused,.ant-select-open) :deep(.ant-select-selector) { border-color:var(--primary) !important; box-shadow:0 0 0 3px var(--primary-a10); }
.settings-quality { --quality-select-height: 38px; }
.filename-control { display: grid; gap: 5px; min-width: 0; }
.filename-control .settings-select { width: 100%; }
.filename-preview { color: var(--text-2); font-size: 12px; overflow-wrap: anywhere; }
.settings-field-row.fields-disabled { opacity: .55; }
.filename-control, .settings-row :deep(.ant-input) { width: min(300px, 52%); }
.settings-row select, .settings-row input:not([type="color"]) { width: min(300px, 52%); min-height: 38px; padding: 0 11px; border: 1px solid var(--border); border-radius: 6px; color: var(--text-strong); background: var(--surface); }
.settings-row select:focus-visible, .settings-row input:focus-visible { border-color: var(--primary); outline: 3px solid var(--primary-a10); outline-offset: 1px; }
.settings-row input[type="color"] { width: 46px; height: 34px; padding: 2px; border: 1px solid var(--border); border-radius: 6px; background: var(--surface); }
.lyric-format-options { display: grid; width: min(460px, 62%); grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.lyric-format-options .ant-btn {
  display: grid;
  height: auto;
  min-width: 0;
  min-height: 58px;
  align-content: center;
  justify-items: start;
  gap: 4px;
  padding: 9px 11px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
  text-align: start;
  white-space: normal;
}
.lyric-format-options .ant-btn:hover { border-color: var(--primary); background: var(--surface-muted); }
.lyric-format-options .ant-btn[aria-pressed="true"] { border-color: var(--primary); background: var(--primary-a06); }
.lyric-format-options strong { color: var(--text-strong); font-size: 12px; line-height: 1.25; }
.lyric-format-options .ant-btn[aria-pressed="true"] strong { color: var(--primary); }
.lyric-format-options small, .settings-copy small { color: var(--text-2); font-size: 10px; font-weight: 400; line-height: 1.5; }
.settings-copy { display: grid; gap: 3px; }
.appearance-heading { display:flex; align-items:center; justify-content:space-between; }
.appearance-heading label { display:flex; align-items:center; gap:10px; color:var(--text-2); font-size:13px; font-weight:500; }
.theme-picker { padding:9px 0 16px; }
.theme-options { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:clamp(8px,1.2vw,16px); }
.theme-option.ant-btn { display:block; width:100%; height:auto; padding:5px; min-width:0; border:1px solid var(--border); border-radius:15px; text-align:left; background:var(--surface); color:var(--text-strong); transition:transform .2s,border-color .2s; }
.theme-option.ant-btn:hover { border-color:var(--primary); transform:translateY(-2px); }
.theme-option.ant-btn[aria-pressed=true] { border-color:var(--primary); background:var(--primary-a06); box-shadow:0 0 0 2px var(--primary-a10); }
.theme-preview { display:block; position:relative; height:clamp(82px,8vw,116px); overflow:hidden; border-radius:10px; }
.scene { position:absolute; inset:0; display:grid; place-items:center; background:radial-gradient(ellipse at 15% 0%,color-mix(in srgb,var(--theme-accent) 18%,transparent),transparent 80%),var(--bg); }
.sample-play { position:absolute; top:24%; right:7%; height:34%; aspect-ratio:1; border-radius:50%; background:var(--theme-accent); }
.sample-play::before { content:''; position:absolute; inset:27% 26% 27% 37%; background:var(--ink-on-fill); clip-path:polygon(0 0,100% 50%,0 100%); }
.sample-player { position:relative; width:82%; max-width:170px; aspect-ratio:2; background:var(--surface); border:1px solid var(--border-2); box-shadow:0 6px 16px #0002; border-radius:9px; }
.sample-disc { --label-color:var(--theme-accent); position:absolute; top:13%; left:7%; height:58%; aspect-ratio:1; box-shadow:0 2px 5px #0004; }
.sample-info { position:absolute; top:22%; left:42%; width:29%; height:7%; border-radius:3px; background:var(--text-strong); }
.sample-info::after { content:''; position:absolute; top:220%; width:65%; height:83%; left:0; background:var(--text-3); border-radius:3px; }
.sample-progress { position:absolute; bottom:13%; left:7%; width:86%; height:3px; border-radius:4px; background:linear-gradient(90deg,var(--theme-accent) 44%,var(--track) 44%); }
.sample-progress::after { content:''; position:absolute; left:43%; top:-2px; width:7px; height:7px; border-radius:50%; background:var(--theme-accent); }
.theme-caption { display:flex; justify-content:space-between; align-items:center; padding:9px 7px 4px; font-size:13px; font-weight:600; min-height:33px; }
.theme-caption .theme-selected { display:grid; place-items:center; background:var(--primary-button); color:var(--ink-on-fill); width:18px; height:18px; font-size:11px; border-radius:50%; }
.accent-row small { color:var(--text-2); margin-left:8px; }
.custom-accent { position:relative; display:flex; gap:6px; align-items:center; padding:4px 10px; border-radius:9px; border:1px solid var(--border); color:var(--text); font-size:12px; }
.custom-accent.custom { box-shadow:inset 0 -3px var(--swatch); }
.custom-accent:focus-within { outline:2px solid var(--primary); }
.settings-row .custom-accent input[type=color] { position:absolute; inset:0; opacity:0; width:100%; height:100%; cursor:pointer; }
@media(max-width:800px) { .theme-options { grid-template-columns:repeat(2,minmax(0,1fr)); } }
.theme-swatches { display: flex; flex-wrap: wrap; align-items:center; gap: 11px; padding: 4px 2px; }
.theme-swatches .ant-btn { width: 25px; min-width: 25px; height: 25px; min-height: 25px; padding: 0; border: 2px solid var(--surface); border-radius: 50%; outline: 1px solid var(--border); cursor: pointer; transition: transform .16s, outline-color .16s; }
.theme-swatches .theme-default-swatch { background-image: linear-gradient(135deg, var(--theme-accent) 50%, var(--surface-muted) 50%); }
.theme-swatches .ant-btn:hover { transform: scale(1.12); }
.theme-swatches .ant-btn[aria-pressed="true"] { outline: 2px solid var(--primary); outline-offset: 2px; }
.settings-field-row { align-items: flex-start; }
.settings-field-row :deep(.ant-checkbox-group) { display: flex; flex-wrap: wrap; gap: 8px 16px; }
.settings-field-row :deep(.ant-checkbox-wrapper) { color: var(--text-2); }
.ktv-palette-options { display: grid; width: min(540px, 65%); grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 7px; }
@media (max-width:960px) { .ktv-palette-options { grid-template-columns:repeat(3,minmax(0,1fr)); } }
.ktv-palette-option.ant-btn {
  display: grid;
  height: auto;
  min-height: 52px;
  align-content: center;
  gap: 5px;
  padding: 7px 8px;
  border: 1px solid var(--border);
  border-radius: 8px;
  color: var(--text-2);
  background: var(--surface);
  font: inherit;
  font-size: 10px;
  white-space: normal;
}
.ktv-palette-option.ant-btn:hover { border-color: var(--primary); color: var(--text-strong); background: var(--surface-muted); }
.ktv-palette-option.ant-btn[aria-pressed="true"] { border-color: var(--primary); color: var(--text-strong); background: var(--primary-a06); }
.ktv-preview-controls { display: grid; gap: 8px; width: min(460px, 100%); }
.ktv-color-pickers, .ktv-color-pickers label { display: flex; align-items: center; gap: 8px; }
.ktv-color-pickers { flex-wrap: wrap; gap: 20px; }
.ktv-lyric-sample { width: fit-content; margin-top: 4px; font-size: 18px; background-clip: text; color: transparent; }
.ktv-gradient-preview { display: block; width: 100%; height: 15px; border-radius: 3px; box-shadow: inset 0 0 0 1px rgb(0 0 0 / 10%); }
.ktv-palette-label { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 3px; }
.ktv-palette-label :deep(.anticon) { color: var(--primary); font-size: 9px; }
.settings-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
@media (max-width: 600px) {
  .settings-heading { align-items: flex-start; }
  .settings-row { align-items: flex-start; flex-direction: column; justify-content: center; gap: 9px; padding: 10px 2px; }
  .settings-quality, .filename-control, .settings-select, .settings-row :deep(.ant-input), .settings-row select, .settings-row input:not([type="color"]) { width: 100%; }
  .ktv-palette-options, .lyric-format-options { width: 100%; }
  .theme-options { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .settings-actions { justify-content: flex-start; }
  .settings-actions :deep(.ant-btn) { flex: 1 1 auto; }
}
.index { display:grid; border:1px solid var(--border); background:var(--surface-raised); border-radius:16px; padding:0 16px; }
.index button { display:flex; align-items:center; gap:14px; min-height:60px; padding:0; font-size:15px; border:0; background:none; color:var(--text-strong); }
.index button + button { border-top:1px solid var(--border); }
.index .anticon:first-child { color:var(--primary); font-size:18px; }
.index small,.index .anticon:last-child { margin-left:auto; color:var(--text-2); font-size:12px; }
.index small + .anticon { margin-left:0; }
@media(max-width:800px) { .settings-group > h3:not(.appearance-heading) { display:none; } }
.local-data { margin-bottom:22px }
.local-row,.local-record { display:flex; align-items:center; min-height:52px; border-bottom:1px solid var(--border); font-size:14px; overflow-wrap:anywhere }
.local-row span { margin-right:auto }
.local-row button { color:var(--primary); background:none; border:none; min-width:48px; min-height:44px }
.local-row .clear { color:var(--danger) }
.local-data > small { display:block; margin-top:18px; color:var(--text-2) }
.index { padding:0; border:0; background:none; overflow:hidden }
.index button { background:var(--surface-raised); padding:0 15px; gap:10px; min-width:0; font-size:14px }
.index button:is(:first-child,:nth-child(4),:nth-child(6),:last-child) { border-radius:16px 16px 0 0; border-top:none }
.index button:is(:nth-child(3),:nth-child(5),:nth-child(9)) { border-radius:0 0 16px 16px; margin-bottom:16px }
.index button:last-child { border-radius:16px }
.index button:active { background:var(--primary-a10) }
.local-data b { color:var(--text-2); background:var(--surface-muted); padding:2px 8px; border-radius:10px; font-size:12px }
@media(pointer:coarse) and (orientation:landscape) and (max-height:560px){ .settings-view { padding-inline:env(safe-area-inset-left) env(safe-area-inset-right) } }
</style>
