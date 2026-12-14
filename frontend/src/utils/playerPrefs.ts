import { ref, watch } from 'vue'

const resetSignal=ref(0)
export function resetPlayerChoices() {
  for(const key of ['time','line','fade','lyricLanguage','lyricSize','mobile_stage','folded','picture_font','picture','haptic']) {
    localStorage.removeItem('ct_player_'+key)
  }
  resetSignal.value++
}
export function localChoice<T extends string>(name:string, values:readonly T[]) {
  const key = 'ct_player_' + name
  const choice = ref<T>(values[0])
  try {
    const saved = localStorage.getItem(key)
    choice.value = values.find(item => item === saved) ?? values[0]
  } catch { /* Optional preference */ }
  watch(resetSignal,()=>{ choice.value=values[0] })
  watch(choice, value => {
    try { localStorage.setItem(key, String(value)) } catch { /* Session only */ }
  })
  return choice
}

export const timeDisplay = localChoice('time',['total','remaining'] as const)
export const miniLine = localChoice('line',['歌手','歌词','交替'] as const)
export const fade = localChoice('fade',['关','开'] as const)

export const phoneLanguage = localChoice('lyricLanguage',['双语','原文','译文'] as const)
export const phoneSize = localChoice('lyricSize',['16','12','14','18','20','22','24'])
