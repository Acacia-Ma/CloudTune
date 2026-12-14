<script setup lang="ts">
import { ref } from 'vue'
import { CloseOutlined, CustomerServiceOutlined, GithubOutlined, GlobalOutlined, InfoCircleOutlined } from '@ant-design/icons-vue'

const about = ref<HTMLDialogElement>()
const version = import.meta.env.CLOUDTUNE_VERSION
const builtAt = import.meta.env.CLOUDTUNE_BUILT_AT
const dev = import.meta.env.DEV
const release = import.meta.env.CLOUDTUNE_RELEASE
const notice = '仅供个人学习和研究使用，请遵守相关法律法规及版权规定。'
const blog = 'https://acacia-ma.com/'
const engine = 'https://github.com/Suxiaoqinx/Netease_url'
defineExpose({showAbout:()=>about.value?.showModal()})
</script>

<template>
  <footer class="page-footer">
    <div class="identity">
      <CustomerServiceOutlined /><strong>CloudTune</strong>
      <a :href="blog" target="_blank" rel="noopener">© {{ builtAt.slice(0, 4) }} Acacia_Ma</a>
    </div>
    <p>{{ notice }}</p>
    <nav aria-label="项目链接">
      <a :href="engine" target="_blank" rel="noopener" title="底层解析引擎 · Suxiaoqinx/Netease_url"><GithubOutlined /> 解析引擎</a>
      <a :href="blog" target="_blank" rel="noopener"><GlobalOutlined /> 博客</a>
      <button class="footer-version" :title="'关于本站 · 构建于 ' + builtAt + '（北京时间）'" aria-label="关于本站" @click="about?.showModal()">
        <InfoCircleOutlined /> v{{ version }}
      </button>
    </nav>
  </footer>

  <dialog ref="about" class="about" aria-labelledby="about-heading" @click.self="about?.close()">
    <section>
      <button class="close" aria-label="关闭关于本站" autofocus @click="about?.close()"><CloseOutlined /></button>
      <header>
        <img src="/assets/vinyl-1.svg" width="66" height="66" alt="">
        <div><h2 id="about-heading">关于本站</h2><span>CloudTune · 云音</span></div>
      </header>
      <dl>
        <div><dt>{{ release ? '发布版本' : '前端版本' }}</dt><dd>v{{ version }}</dd></div>
        <div><dt>{{ dev ? '开发服务启动' : '构建时间' }}（北京时间）</dt><dd>{{ builtAt }}</dd></div>
        <div><dt>二次开发</dt><dd><a :href="blog" target="_blank" rel="noopener"><GlobalOutlined /> Acacia_Ma</a></dd></div>
        <div><dt>底层解析引擎</dt><dd><a :href="engine" target="_blank" rel="noopener"><GithubOutlined /> Suxiaoqinx/Netease_url</a></dd></div>
        <div><dt>前端</dt><dd>Vue 3 + TypeScript</dd></div>
        <div><dt>后端</dt><dd>Flask</dd></div>
      </dl>
      <p>{{ notice }}</p>
    </section>
  </dialog>
</template>

<style scoped>
.page-footer { font-size:12px; line-height:1.55; }
.identity,nav,a,button,header { display:flex; align-items:center; }
.identity { gap:7px; white-space:nowrap; }
.identity > .anticon { font-size:17px; color:var(--primary); }
.identity strong { color:var(--text-strong); font-size:13px; }
p,dd,h2 { margin:0; }
nav { gap:18px; }
a,button { gap:5px; color:var(--text-2); white-space:nowrap; text-decoration:none; transition:color .16s,background .16s; }
nav .anticon { font-size:14px; }
a:hover,button:hover { color:var(--primary); }
button { cursor:pointer; font:inherit; border:0; background:transparent; }
.footer-version { padding:3px 10px; border:1px solid var(--primary-a25); border-radius:99px; background:var(--primary-a06); color:var(--primary); font-variant-numeric:tabular-nums; }
button:hover { background:var(--primary-a15); }
.about { width:min(420px, 94vw); padding:0; margin:auto; color:var(--text-strong); background:var(--surface-raised); border:1px solid var(--border); border-radius:20px; box-shadow:var(--shadow-drop); }
.about::backdrop { background:#0b14188c; backdrop-filter:blur(5px); }
section { padding:26px; background:linear-gradient(160deg,var(--primary-a10),transparent 42%); }
.close { position:absolute; top:14px; right:14px; justify-content:center; width:32px; height:32px; border-radius:50%; }
header { gap:16px; }
header img { filter:drop-shadow(0 5px 6px #0003); }
h2 { font-size:21px; }
header span,dt,.about p { color:var(--text-2); }
header span { font-size:13px; }
dl { margin:20px 0 15px; padding:12px 0; border-block:1px solid var(--border-2); font-size:13px; }
dl div { display:flex; align-items:center; flex-wrap:wrap; gap:4px; padding:7px 0; }
dd { margin-left:auto; font-variant-numeric:tabular-nums; }
dd a { color:var(--primary); font-weight:600; white-space:normal; overflow-wrap:anywhere; }
dd a:hover { text-decoration:underline; }
.about p { font-size:12px; line-height:1.75; }
@media (max-width: 960px) {
  .page-footer { font-size:11px; }
  nav { gap:10px; }
}
@media (max-width: 850px) {
  .page-footer { flex-wrap:wrap; justify-content:center; gap:10px 24px; }
  .page-footer p { order:1; width:100%; text-align:center; }
  .footer-version { min-height:32px; }
  section { padding:20px; }
}
</style>
