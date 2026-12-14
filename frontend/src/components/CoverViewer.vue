<script setup lang="ts">
import { useBack } from '../utils/mobileBack'
import { ref, watch } from 'vue'
import { CloseOutlined, MinusOutlined, PlusOutlined } from '@ant-design/icons-vue'
const props = defineProps<{src:string; name:string}>()
const viewer = ref<HTMLDialogElement>()
const zoom = ref(1)
const x = ref(0), y = ref(0)
let drag: {x:number;y:number;id:number} | undefined
function reset() { zoom.value = 1; x.value = y.value = 0; drag = undefined }
function adjust(delta:number) {
  zoom.value = Math.min(4,Math.max(1,zoom.value + delta))
  if (zoom.value === 1) reset()
}
function grab(e:PointerEvent) {
  if (zoom.value === 1) return
  ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
  drag = {x:e.clientX-x.value,y:e.clientY-y.value,id:e.pointerId}
}
function move(e:PointerEvent) {
  if (!drag || drag.id !== e.pointerId) return
  const max = (zoom.value-1)*Math.min(innerWidth,innerHeight)*.4
  x.value = Math.max(-max,Math.min(max,e.clientX-drag.x))
  y.value = Math.max(-max,Math.min(max,e.clientY-drag.y))
}
watch(()=>props.src,()=>viewer.value?.close())

const visible=ref(false)
useBack(()=>visible.value,()=>viewer.value?.close(),90)
defineExpose({open(){reset();visible.value=true;viewer.value?.showModal()}})
</script>
<template>
  <dialog ref="viewer" @close="visible=false" :aria-label="name+' · 专辑封面'" @click.self="viewer?.close()" @wheel.prevent="adjust($event.deltaY < 0 ? .25 : -.25)" @keydown.stop @dblclick.stop>
    <img :src="src" :alt="name" draggable="false" :style="{translate:x+'px '+y+'px',scale:zoom}" @pointerdown="grab" @pointermove="move" @lostpointercapture="drag=undefined" @dblclick="zoom===1?adjust(1):reset()">
    <div>
      <button aria-label="缩小" :disabled="zoom<=1" @click="adjust(-.25)"><MinusOutlined/></button>
      <button title="恢复大小" @click="reset">{{ Math.round(zoom*100) }}%</button>
      <button aria-label="放大" :disabled="zoom>=4" @click="adjust(.25)"><PlusOutlined/></button>
      <button aria-label="关闭封面" @click="viewer?.close()"><CloseOutlined/></button>
    </div>
  </dialog>
</template>
<style scoped>
dialog { padding:0; border:0; margin:0; background:transparent; width:100vw; height:100dvh; max-width:none; max-height:none; overflow:hidden; }
dialog[open] { display:grid; place-items:center; }
dialog::backdrop { background:#090b10cc; backdrop-filter:blur(18px); }
img { width:min(80vmin,960px); aspect-ratio:1; object-fit:contain; box-shadow:0 12px 56px #0006; border-radius:12px; touch-action:none; cursor:grab; }
div { position:absolute; bottom:2vh; background:#101317db; padding:4px; border-radius:30px; display:flex; }
button { height:38px; min-width:40px; background:none; color:white; border:0; border-radius:24px; cursor:pointer; }
button:hover { background:#fff2; }
button:disabled { opacity:.4; }
</style>
