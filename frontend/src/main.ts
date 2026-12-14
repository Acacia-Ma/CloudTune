import { createApp } from 'vue'
import Antd from 'ant-design-vue'
import 'ant-design-vue/dist/reset.css'
import App from './App.vue'
import './style.css'

import { applyAppearance, palette } from './utils/appearance'
import { loadPreferences } from './utils/preferences'

const initial = loadPreferences()
applyAppearance(palette(initial.theme, window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ?? false), initial.color)

async function start() {
  const response = await fetch('/access/state', { cache: 'no-store' })
  const state = response.ok ? await response.json() : null
  if (state?.login_required) {
    window.location.replace('/access/login')
    return
  }
  createApp(App, { account: state?.account }).use(Antd).mount('#app')
}

void start().catch(() => createApp(App).use(Antd).mount('#app'))
