import { ref, watch } from 'vue'
import type { Track, Preferences } from '../types/music'
import type { DownloadState } from '../components/DownloadNotice.vue'
import type { Transfer } from './transferCache'
import type { DownloadRecord } from './mobileLibrary'

export interface SingleJob {
  key: string
  track: Track
  quality: string
  fields: string[]
  zip: boolean
  naming: string
  lyricFormat: Preferences['lyricFormat']
  updated: number
  transfer: Transfer
  state: DownloadState
}

export interface BatchRun {
  record: DownloadRecord
  selected: Track[]
  transfers: Record<string, Transfer>
  stopping: boolean
}

// sessionStorage survives reloads but other tabs do not normally adopt this tab's queue.
export function downloadSession(account: string) {
  const singles = ref<SingleJob[]>([])
  const batch = ref<BatchRun>()
  const storageFailed = ref(false)
  const key = 'ct_active_downloads:' + account
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) || '{}')
    if (Array.isArray(saved.singles)) {
      singles.value = saved.singles.filter((job: SingleJob) => job?.track?.id && job.transfer &&
        typeof job.key === 'string' && Array.isArray(job.fields) && job.state?.kind)
    }
    const run = saved.batch
    if (run?.record?.prefs && Array.isArray(run.selected) && run.transfers &&
        Array.isArray(run.record.rest) && Array.isArray(run.record.failed)) batch.value = run
  } catch { storageFailed.value = true }

  function persist() {
    try {
      if (batch.value || singles.value.length) {
        sessionStorage.setItem(key, JSON.stringify({ singles: singles.value, batch: batch.value }))
      } else sessionStorage.removeItem(key)
    } catch { storageFailed.value = true }
  }
  watch([singles, batch], persist, { deep: true, flush: 'sync' })
  return { singles, batch, storageFailed }
}
