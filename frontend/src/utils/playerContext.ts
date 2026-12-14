import { ref, watch, type InjectionKey, type Ref } from 'vue'
import type { Preferences, Track } from '../types/music'

export type Continuation = NonNullable<Preferences['continuation']>
export type RadioControls = {
  mode: Continuation
  canUseResults: boolean
  status?: string
  retry?: () => void
  change: (mode: Continuation) => void
}
export const queueContext: InjectionKey<{
  undo?: () => void
  next?: Readonly<Ref<Track | undefined>>
  pending?: Readonly<Ref<Track['id'] | null | undefined>>
  elapsed: Ref<number>
  duration: Ref<number>
  mode: Readonly<Ref<string>>
  radio: Readonly<Ref<RadioControls | undefined>>
}> = Symbol('queue')
export const scrubbingKey: InjectionKey<Ref<boolean>>=Symbol('scrubbing')
export const paletteKey: InjectionKey<(key:string,start?:string,end?:string)=>void> = Symbol('mobilePalette')
export const offsetKey: InjectionKey<Ref<number>> = Symbol('lyricDelay')

const delayRevision=ref(0)
export function clearLyricOffsets() {
  const keys=Object.keys(localStorage).filter(k=>k.startsWith('ct_lyric_delay:'))
  keys.forEach(k=>localStorage.removeItem(k))
  delayRevision.value++
}
export function useLyricDelay(songId: () => Track['id']) {
  const delay = ref(0)
  const key = () => 'ct_lyric_delay:' + songId()
  watch(songId, () => {
    delay.value = 0
    try {
      const saved = Number(localStorage.getItem(key()))
      if (Number.isFinite(saved) && Math.abs(saved) <= 10) delay.value = saved
    } catch { /* Session only when storage is unavailable. */ }
  }, { immediate: true, flush: 'sync' })
  watch(delayRevision,()=>{delay.value=0})
  watch(delay, value => {
    try {
      if (value) localStorage.setItem(key(), String(value))
      else localStorage.removeItem(key())
    } catch { /* Keep the live adjustment. */ }
  })
  return delay
}

export const trackMenuKey: InjectionKey<{
  pack: () => boolean
  artist: (track:Track) => void
  detail: (track:Track) => void
  download: (track:Track) => void
  inQueue?: (track:Track)=>boolean
  noLyrics?: (track:Track)=>boolean
  lyrics: (track:Track) => void
}> = Symbol('trackMenu')
