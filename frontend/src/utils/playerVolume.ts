import { reactive, type InjectionKey } from 'vue'

const defaultSound = { volume: 1, muted: false, restore: 1 }

function readVolumePreference(volumeStorageKey: string) {
  try {
    const saved = JSON.parse(localStorage.getItem(volumeStorageKey) ?? 'null')
    if (typeof saved?.volume === 'number' && saved.volume >= 0 && saved.volume <= 1 && typeof saved.muted === 'boolean') {
      const restore = typeof saved.restore === 'number' && saved.restore > 0 && saved.restore <= 1
        ? saved.restore : saved.volume || 0.35
      return { volume: saved.volume as number, muted: saved.muted as boolean, restore }
    }
  } catch {
    // Private browsing may disable storage.
  }
  return { ...defaultSound }
}

export function createPlayerVolume(volumeStorageKey = 'ct_player_volume') {
  const state = reactive(readVolumePreference(volumeStorageKey))
  function save() {
    try {
      localStorage.setItem(volumeStorageKey, JSON.stringify(state))
    } catch {
      // Keep the current session usable even without storage.
    }
  }
  return {
    get volume() { return state.volume },
    get muted() { return state.muted },
    get audible() { return state.muted ? 0 : state.volume },
    set(value: number, beforeDrag: number) {
      state.restore = value || beforeDrag || state.restore
      state.volume = value
      state.muted = false
      save()
    },
    toggle() {
      if (state.volume === 0) {
        state.volume = state.restore
        state.muted = false
      } else state.muted = !state.muted
      save()
    },
  }
}

export type PlayerVolume = ReturnType<typeof createPlayerVolume>
export const playerVolumeKey: InjectionKey<PlayerVolume> = Symbol('playerVolume')
