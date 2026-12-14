<script setup lang="ts">
import MobileSheet from './MobileSheet.vue'
import { qualityOptions as options } from '../utils/quality'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { CheckOutlined, DownOutlined, LoadingOutlined } from '@ant-design/icons-vue'
import { Select } from 'ant-design-vue'

const quality = defineModel<string>('value', { required: true })
defineProps<{ inputId: string; disabled?: boolean; loading?: boolean }>()
const phoneQuery = window.matchMedia?.('(max-width: 800px), (orientation:landscape) and (max-height:560px) and (pointer:coarse)')
const isPhone = ref(Boolean(phoneQuery?.matches))
const sheet = ref(false)
function resize(event: MediaQueryListEvent) {
  if (!event.matches) sheet.value=false
  isPhone.value = event.matches
}
onMounted(() => phoneQuery?.addEventListener('change', resize))
onUnmounted(() => phoneQuery?.removeEventListener('change', resize))

const label = computed(() => options.find(option => option.value === quality.value)?.label || quality.value)
function selectQuality(value: unknown) {
  sheet.value=false
  if (typeof value === 'string') quality.value = value
}
</script>

<template>
  <Select
    v-if="!isPhone"
    :disabled="disabled"
    :loading="loading"
    class="quality-select"
    popup-class-name="quality-menu"
    :id="inputId"
    :value="quality"
    :options="options"
    :list-height="340"
    :virtual="false"
    @update:value="selectQuality"
  >
    <template #option="option">
      <span class="quality-option">
        <span>{{ option.label }}</span>
        <CheckOutlined v-if="option.value === quality" aria-hidden="true" />
      </span>
    </template>
  </Select>
  <template v-else>
    <button :id="inputId" type="button" class="quality-trigger" aria-haspopup="dialog"
      :aria-controls="inputId + '-sheet'" :disabled="disabled" :aria-busy="loading" @click="sheet=true">
      {{ label }} <LoadingOutlined v-if="loading" /><DownOutlined v-else />
    </button>
    <MobileSheet v-if="sheet" :sheet-id="inputId + '-sheet'" title="选择音质" @close="sheet=false">
      <div class="quality-choices">
        <button v-for="option in options" :key="option.value" type="button"
          :aria-pressed="option.value === quality" @click="selectQuality(option.value)">
          {{ option.label }} <CheckOutlined v-if="option.value === quality" />
        </button>
      </div>
    </MobileSheet>
  </template>
</template>

<style scoped>
.quality-trigger { display:flex;align-items:center;justify-content:space-between;gap:3px; width: 100%; min-width: 0; height: var(--quality-select-height, 42px); padding: 0 12px; color: var(--text-strong); background: var(--surface); border: 1px solid var(--border); border-radius: 8px; }
.quality-trigger:disabled { opacity: .65; cursor: default; }
.quality-trigger .anticon { color: var(--text-2); font-size: 12px; }
.quality-choices { overflow-y: auto; overscroll-behavior: contain; padding: 6px 2px; }
.quality-choices button { width: 100%; border-radius: 8px; }
.quality-choices button[aria-pressed="true"] { color: var(--primary); background: var(--primary-a10); font-weight: 650; }
.quality-select.ant-select {
  min-width: 0;
  width: 100%;
  height: var(--quality-select-height, 42px);
  font-size: 13px;
}

.quality-select.ant-select :deep(.ant-select-selector) {
  height: 100%;
  padding-inline: 12px;
  border-radius: 8px !important;
  box-shadow: none;
}

.quality-select.ant-select :deep(.ant-select-selection-item) {
  align-self: center;
  padding-inline-end: 20px;
  color: var(--text-strong);
  line-height: normal;
}

.quality-select.ant-select :deep(.ant-select-arrow) {
  inset-inline-end: 12px;
  color: var(--text-2);
  transition: transform .16s ease;
}

.quality-select.ant-select-open :deep(.ant-select-arrow) { transform: rotate(180deg); }

.quality-select.ant-select:hover :deep(.ant-select-selector),
.quality-select.ant-select-focused :deep(.ant-select-selector) {
  border-color: var(--primary) !important;
}

.quality-select.ant-select-focused :deep(.ant-select-selector) {
  box-shadow: 0 0 0 3px var(--primary-a10);
}
.quality-choices button { display:flex; align-items:center; justify-content:space-between; padding:0 14px; min-height:46px; background:none; border:0; border-radius:10px; color:var(--text-strong) }
.quality-trigger { white-space:nowrap }
</style>

<style>
.quality-menu.ant-select-dropdown {
  padding: 5px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface-raised);
  box-shadow: var(--shadow-drop);
}

.quality-menu .ant-select-item-option {
  min-height: 36px;
  align-items: center;
  padding: 7px 10px;
  border-radius: 6px;
  color: var(--text);
  font-size: 13px;
  line-height: 1.5;
}

.quality-menu .ant-select-item-option-active:not(.ant-select-item-option-disabled) {
  color: var(--text-strong);
  background: var(--surface-muted);
}

.quality-menu .ant-select-item-option-selected:not(.ant-select-item-option-disabled) {
  color: var(--text-strong);
  background: var(--primary-a10);
  font-weight: 650;
}

.quality-menu .ant-select-item-option-selected.ant-select-item-option-active {
  background: var(--primary-a15);
}

.quality-menu .quality-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.quality-menu .quality-option .anticon-check {
  color: var(--ok);
}
</style>
