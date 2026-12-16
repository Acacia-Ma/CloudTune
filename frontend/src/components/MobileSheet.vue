<script setup lang="ts">
import { motionEnabled } from '../utils/motion'
import { onMounted, ref } from 'vue'
import { useBack } from '../utils/mobileBack'
defineProps<{ title:string; done?:boolean; sheetId?:string }>()
const emit = defineEmits<{ close:[] }>()
const dialog = ref<HTMLDialogElement>()
onMounted(() => {
  const panel = dialog.value
  if (!panel) return
  if (typeof panel.showModal === 'function') panel.showModal()
  else panel.open = true
})
let leaving = false
function dismiss() {
  if (leaving) return
  const panel = dialog.value
  if (!motionEnabled() || !panel?.animate) return emit('close')
  leaving = true
  const side = panel.id === 'download-tasks' && window.innerWidth > 800
  panel.classList.add('leaving')
  const animation = panel.animate([
    { opacity: 1, transform: 'none' },
    { opacity: 0, transform: side ? 'translateX(48px)' : 'translateY(48px)' },
  ], { duration: 185, easing: 'ease-in', fill: 'forwards' })
  animation.finished.then(() => emit('close'), () => emit('close'))
}
useBack(()=>true, dismiss,80)
const expanded=ref(false)
const shift=ref(0)
let origin=0
function begin(e:PointerEvent) {
  origin=e.clientY
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}
function move(e:PointerEvent) {
  if((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) shift.value=e.clientY-origin
}
function finish(){
  if(shift.value>72) dismiss()
  else if(shift.value < -32) expanded.value=true
  shift.value=0
}
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" :id="sheetId" class="phone-sheet" :class="{expanded}" :style="shift ? {translate:'0 '+Math.max(-12,shift)+'px',transition:'none'} : undefined" :aria-label="title" @cancel.prevent="dismiss()" @click.self="dismiss()">
      <section>
        <button type="button" class="handle" :aria-label="expanded?'缩小面板':'展开面板'" @pointerdown="begin" @pointermove="move" @pointerup="finish" @pointercancel="shift=0" @click="$event.detail===0 && (expanded=!expanded)"></button>
        <h3>{{ title }}</h3>
        <slot />
        <button class="sheet-close" @click="dismiss()">{{done?'完成':'取消'}}</button>
      </section>
    </dialog>
  </Teleport>
</template>

<style scoped>
@media(min-width:801px) {
  #download-tasks { margin:0 0 0 auto; inset:0; width:min(440px,45vw); height:100dvh; max-height:100dvh; border-radius:20px 0 0 20px; animation:enter-side .29s var(--glide) }
  #download-tasks .handle { display:none }
  #download-tasks section { padding:0 24px 24px; grid-template-columns:1fr auto; align-items:center }
  #download-tasks h3,#download-tasks .sheet-close { grid-row:1; position:sticky; top:0; z-index:1; background:var(--surface-raised); margin:0; padding:20px 0 }
  #download-tasks h3 { margin-right:-8px }
  #download-tasks .sheet-close { grid-column:2; border-radius:0; padding-inline:12px }
  #download-tasks :slotted(.task-info) { grid-column:1/-1 }
  @keyframes enter-side { from { transform:translateX(40px); opacity:0 } }
}

:global(html:has(.phone-sheet[open])) { overflow:hidden }
.phone-sheet { inset:auto 0 0; margin:0 auto; padding:0; border:none; width:min(100%,540px); max-width:100%; max-height:88dvh; overflow:auto; overscroll-behavior:contain; border-radius:24px 24px 0 0; color:var(--text-strong); background:var(--surface-raised); }
.phone-sheet::backdrop { background:#090b1266; backdrop-filter:blur(4px); animation:shade-in .22s ease-out }
.phone-sheet.leaving::backdrop { animation:shade-out .185s ease-in forwards }
@keyframes shade-in { from { opacity:0 } }
@keyframes shade-out { to { opacity:0 } }
section { display:grid; gap:8px; padding:0 20px calc(14px + env(safe-area-inset-bottom)); }
h3 { overflow-wrap:anywhere; margin:0 0 6px; font-size:18px; color:inherit }
section :slotted(button),.sheet-close { border:0; border-radius:12px; color:inherit; background:var(--primary-a10); min-height:46px; font-weight:600 }
.sheet-close { margin-top:6px; background:transparent; color:var(--primary) }
section :slotted(button:disabled) { opacity:.45 }
.phone-sheet { transition:translate .2s; animation:rise .28s var(--glide) }
.phone-sheet.expanded { height:88dvh }
.phone-sheet.expanded section { min-height:100%; grid-template-rows:auto auto; align-content:start }
.handle { position:sticky; top:0; z-index:1; background:var(--surface-raised); border:none; display:grid; place-items:center; height:26px; touch-action:none }
.handle::after { content:''; width:40px; height:4px; border-radius:5px; background:var(--border-2) }
.sheet-close { position:sticky; bottom:0; background:var(--surface-raised) }
@keyframes rise { from { transform:translateY(40px); opacity:0 } }

.phone-sheet h3 { overflow-wrap:anywhere }
@media(orientation:landscape) and (pointer:coarse) and (max-height:560px){
  .phone-sheet section { padding-top:12px }
  .phone-sheet .handle { display:none }
  .phone-sheet h3 { grid-row:1; padding-right:60px; margin:0; align-self:center; grid-column:1 }
  .phone-sheet .sheet-close { grid-row:1; grid-column:1; align-self:start; justify-self:end; position:static; padding:0 8px; min-height:36px; margin:0 }
  .phone-sheet,.phone-sheet.expanded { inset:0 0 0 auto; margin:0; width:min(440px,85vw); height:100dvh; max-height:100dvh; border-radius:20px 0 0 20px; padding-right:env(safe-area-inset-right) }
}
</style>
