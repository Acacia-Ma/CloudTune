<script setup lang="ts">
import { Dropdown, Menu, MenuItem } from 'ant-design-vue'
import { CheckOutlined, AimOutlined, ArrowDownOutlined, ArrowUpOutlined, DeleteOutlined, MoreOutlined, PlusOutlined, StepForwardOutlined } from '@ant-design/icons-vue'
import type { Track } from '../types/music'
import type { QueueEdit } from '../utils/playQueue'

function menuRoot(trigger: HTMLElement) {
  return trigger.closest('dialog') ?? document.body
}
defineProps<{ track: Track; position?:number; index?: number; count?: number; current?: boolean }>()
const emit = defineEmits<{ edit: [QueueEdit]; locate: [] }>()
</script>

<template>
  <Dropdown :get-popup-container="menuRoot" :trigger="['click']" overlay-class-name="queue-action-menu" placement="bottomRight">
    <button type="button" class="queue-options" :aria-label="'队列操作：' + track.name" :title="position ? '已在队列第 '+position+' 首' : '队列操作'" :class="{queued:position}" >
      <MoreOutlined v-if="index !== undefined" /><CheckOutlined v-else-if="position" /><PlusOutlined v-else />
    </button>
    <template #overlay>
      <Menu>
        <MenuItem v-if="position" key="locate" @click="emit('locate')"><AimOutlined /> 定位第 {{position}} 首</MenuItem>
        <MenuItem v-if="position && !current" key="remove-result" danger @click="emit('edit',{action:'remove',track})"><DeleteOutlined /> 移出队列</MenuItem>
        <MenuItem v-if="index === undefined && !position"  key="append" @click="emit('edit', { action: 'append', track })"><PlusOutlined /> 加入队列</MenuItem>
        <MenuItem v-if="!current" key="next" @click="emit('edit', { action: 'next', track })"><StepForwardOutlined /> 下一首播放</MenuItem>
        <template v-if="index !== undefined">
          <MenuItem key="up" :disabled="index === 0" @click="emit('edit', { action: 'up', track })"><ArrowUpOutlined /> 上移</MenuItem>
          <MenuItem key="down" :disabled="index + 1 === count" @click="emit('edit', { action: 'down', track })"><ArrowDownOutlined /> 下移</MenuItem>
          <MenuItem v-if="!current" key="remove" danger @click="emit('edit', { action: 'remove', track })"><DeleteOutlined /> 移出队列</MenuItem>
        </template>
      </Menu>
    </template>
  </Dropdown>
</template>

<style scoped>
.queue-options {
  display: inline-grid; place-items: center; flex: none; width: 34px; height: 36px;
  border: none; background: transparent; color: var(--text-2); border-radius: 12px;
  font-size: 17px; cursor: pointer; vertical-align: middle;
}
.queue-options.queued { color:var(--primary) }
.queue-options.queued :deep(.anticon-check) { animation:check-in .25s ease-out }
@keyframes check-in { from { transform:scale(.55); opacity:.45 } }
.queue-options:hover, .queue-options[aria-expanded=true] { color: var(--primary); background: var(--primary-a10); }
</style>

<style>
.queue-action-menu.ant-dropdown { z-index:1150; }
.queue-action-menu .ant-dropdown-menu {
  min-width: 152px; padding: 5px; border: 1px solid var(--border);
  border-radius: 12px; background: var(--surface-raised); box-shadow: 0 10px 30px #0003;
}
.queue-action-menu .ant-dropdown-menu .ant-dropdown-menu-item { color: var(--text-strong); min-height: 38px; border-radius: 8px; }
.queue-action-menu .ant-dropdown-menu .ant-dropdown-menu-item:hover { background: var(--primary-a10); }
.queue-action-menu .ant-dropdown-menu .ant-dropdown-menu-item-disabled { opacity: .42; }
.queue-action-menu .ant-dropdown-menu .ant-dropdown-menu-item-danger { color: var(--danger); }
</style>
