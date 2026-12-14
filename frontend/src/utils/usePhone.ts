import { onUnmounted, ref } from 'vue'

export function usePhone(includeLandscape=false) {
  const query = window.matchMedia?.(includeLandscape ? '(max-width: 800px), (orientation:landscape) and (max-height:560px) and (pointer:coarse)' : '(max-width: 800px)')
  const phone = ref(!!query?.matches)
  function sync() { phone.value = !!query?.matches }
  query?.addEventListener?.('change', sync)
  onUnmounted(() => query?.removeEventListener?.('change', sync))
  return phone
}
