<script setup lang="ts">
import { useDownloadPermission } from '../utils/downloadPermission'
const canDownload = useDownloadPermission()
import { ref } from 'vue'
import { LockOutlined, LogoutOutlined, DownloadOutlined, EllipsisOutlined, UserOutlined, DownOutlined, ArrowUpOutlined, QuestionCircleOutlined, ReloadOutlined, SettingOutlined } from '@ant-design/icons-vue'
import { Button, Tooltip, Popover, Dropdown, Menu, MenuItem } from 'ant-design-vue'

defineProps<{ progress?:number; taskCount?:number; keepPlayback?: boolean; account?: { username: string; admin: boolean; csrf?:string } | null; dark?: boolean; showBacktop?: boolean }>()
const accountOpen = ref(false)
const emit = defineEmits<{ tasks: []; help: []; theme: [event: MouseEvent]; reset: []; settings: []; backtop: [] }>()
</script>

<template>
  <nav class="floating-toolbar" aria-label="快捷操作">
    <Popover v-if="account" v-model:open="accountOpen" trigger="click" placement="bottomRight" overlay-class-name="account-popover" :arrow="false">
      <template #content>
        <div class="user-menu">
          <div class="user-identity"><span class="user-avatar" aria-hidden="true">{{ account.username.slice(0, 1).toUpperCase() }}</span>
            <div><strong>{{ account.username }}</strong><small>{{ account.admin ? '管理员' : '普通用户' }}</small></div>
          </div>
          <a :target="keepPlayback ? '_blank' : undefined" rel="noopener" href="/access/?tab=profile"><UserOutlined />个人资料</a>
          <a :target="keepPlayback ? '_blank' : undefined" rel="noopener" href="/access/?tab=account"><LockOutlined />账号安全</a>
          <a v-if="account.admin" :target="keepPlayback ? '_blank' : undefined" rel="noopener" href="/access/"><SettingOutlined />设置中心</a>
          <form v-if="account.csrf" method="post" action="/access/logout">
            <input type="hidden" name="csrf" :value="account.csrf">
            <button class="sign-out"><LogoutOutlined />退出登录</button>
          </form>
        </div>
      </template>
      <button type="button" class="user-trigger" :aria-expanded="accountOpen" aria-label="用户账号菜单" @keydown.esc="accountOpen = false"><span class="user-avatar" aria-hidden="true">{{ account.username.slice(0, 1).toUpperCase() }}</span><span>{{ account.username }}</span><DownOutlined /></button>
    </Popover>
    <Tooltip v-if="canDownload" title="下载任务"><Button class="desktop-action task-trigger" type="text" shape="circle" aria-label="下载任务" @click="emit('tasks')"><DownloadOutlined/><svg v-if="progress!=null" class="download-ring" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="16" fill="none" pathLength="100" :stroke-dasharray="Math.max(3,progress*100)+' 100'"/></svg><i v-if="taskCount" class="task-badge">{{taskCount}}</i></Button></Tooltip>
    <Tooltip title="使用帮助"><Button class="desktop-action" type="text" shape="circle" aria-label="使用帮助" @click="emit('help')"><QuestionCircleOutlined /></Button></Tooltip>
    <Tooltip :title="dark ? '切换浅色模式' : '切换深色模式'"><Button type="text" shape="circle" :aria-label="dark ? '切换浅色模式' : '切换深色模式'" @click="emit('theme', $event)"><span :key="String(dark)" class="theme-glyph" aria-hidden="true">{{ dark ? '☀' : '☾' }}</span></Button></Tooltip>
    <Tooltip title="重置页面"><Button class="desktop-action" type="text" shape="circle" aria-label="重置页面" @click="emit('reset')"><ReloadOutlined /></Button></Tooltip>
    <Tooltip title="偏好设置"><Button class="desktop-action" type="text" shape="circle" aria-label="偏好设置" @click="emit('settings')"><SettingOutlined /></Button></Tooltip>
    <Dropdown :trigger="['click']" placement="bottomRight" overlay-class-name="mobile-toolbar-overlay" :arrow="false">
      <button class="mobile-more" type="button" aria-label="更多" aria-haspopup="menu"><EllipsisOutlined /><i v-if="taskCount" class="task-badge">{{taskCount}}</i></button>
      <template #overlay>
        <Menu>
          <MenuItem v-if="canDownload" key="tasks" @click="emit('tasks')"><DownloadOutlined/> 下载任务 {{taskCount || ""}}</MenuItem>
          <MenuItem key="settings" @click="emit('settings')"><SettingOutlined /> 偏好设置</MenuItem>
          <MenuItem key="help" @click="emit('help')"><QuestionCircleOutlined /> 使用帮助</MenuItem>
          <MenuItem key="reset" @click="emit('reset')"><ReloadOutlined /> 重置页面</MenuItem>
        </Menu>
      </template>
    </Dropdown>
    <Tooltip v-if="showBacktop" title="回到顶部" placement="left"><Button type="primary" shape="circle" class="backtop-button" aria-label="回到顶部" @click="emit('backtop')"><ArrowUpOutlined /></Button></Tooltip>
  </nav>
</template>

<style scoped>
.task-trigger,.mobile-more { position:relative }
.download-ring { position:absolute; inset:0; width:100%; stroke:var(--primary); stroke-width:2; transform:rotate(-90deg); pointer-events:none }
.task-badge { position:absolute; right:0; top:0; min-width:16px; font:600 11px/16px system-ui; color:var(--ink-on-fill); background:var(--primary); border-radius:20px }
</style>
