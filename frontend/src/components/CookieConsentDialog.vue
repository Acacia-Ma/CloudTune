<script setup lang="ts">
import { ref, watch } from 'vue'
import { Button, Checkbox } from 'ant-design-vue'

const props = withDefaults(defineProps<{ open: boolean }>(), { open: false })
const emit = defineEmits<{ 'update:open': [value: boolean]; close: [consent: 'all' | 'necessary'] }>()
const agreement = ref(false)
watch(() => props.open, (open) => { if (open) agreement.value = false })

function choose(value: 'all' | 'necessary') {
  if (value === 'all' && !agreement.value) return
  localStorage.setItem('ct_cookie_consent', value)
  emit('close', value)
  emit('update:open', false)
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="consent-backdrop" role="presentation">
      <section class="consent-dialog" role="dialog" aria-modal="true" aria-labelledby="consent-title">
        <h2 id="consent-title">用户协议与隐私说明</h2>
        <p>继续使用本网站即表示你同意以下协议及隐私政策中所述的 Cookie 使用方式。</p>
        <p>点击“接受全部”即表示你同意我们使用所有 Cookie，你也可以点击“仅必要 Cookie”继续使用。</p>
        <details class="policy-summary">
          <summary>《用户协议》</summary>
          <div><b>用户协议（摘要）</b><br>1. 本工具仅限个人学习与技术研究使用，禁止用于任何商业用途；<br>2. 解析获得的音频资源版权归网易云音乐及原作者所有，请于 24 小时内删除；<br>3. 请勿在任何公开平台宣传或分享本站点；<br>4. 使用本工具产生的一切后果由使用者自行承担。</div>
        </details>
        <details class="policy-summary">
          <summary>《隐私政策》</summary>
          <div><b>隐私政策（摘要）</b><br>1. 本站仅在本地存储你的主题偏好、解析历史等设置信息（localStorage），不会上传至任何服务器；<br>2. 解析请求仅用于获取音乐信息，不收集任何个人身份信息；<br>3. 如需清除本地数据，可在浏览器设置中清除站点数据，或使用「清除历史」功能。</div>
        </details>
        <Checkbox v-model:checked="agreement" data-agreement>我已阅读并同意用户协议与隐私政策</Checkbox>
        <div class="consent-actions"><Button data-consent="necessary" @click="choose('necessary')">仅必要 Cookie</Button><Button type="primary" data-consent="all" :disabled="!agreement" @click="choose('all')">接受全部</Button></div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.consent-backdrop { position: fixed; z-index: 1000; inset: 0; display: grid; place-items: center; padding: 18px; background: rgb(17 24 19 / 52%); backdrop-filter: blur(3px); }
.consent-dialog { width: min(100%, 520px); max-height: min(88vh, 760px); overflow: auto; padding: 24px; border: 1px solid var(--border); border-radius: 8px; color: var(--text); background: var(--surface-raised); box-shadow: var(--shadow-drop); }
.consent-dialog h2 { margin: 0 0 12px; color: var(--text-strong); font-size: 19px; }
.consent-dialog p { margin: 8px 0; color: var(--text-2); font-size: 13px; line-height: 1.7; }
.consent-dialog [data-agreement] { display: flex; align-items: flex-start; margin-top: 16px; color: var(--text); line-height: 1.55; }
.policy-summary { margin: 10px 0; padding: 10px 12px; border: 1px solid var(--border-2); border-radius: 6px; color: var(--text-2); background: var(--surface-muted); font-size: 12px; }
.policy-summary summary { color: var(--primary); cursor: pointer; font-weight: 650; }
.policy-summary div { padding-top: 9px; line-height: 1.8; }
.consent-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 21px; }
@media (max-width: 480px) { .consent-dialog { padding: 20px 16px; } .consent-actions { flex-direction: column-reverse; } .consent-actions :deep(.ant-btn) { width: 100%; } }
</style>
