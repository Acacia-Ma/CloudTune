import { inject, type InjectionKey } from 'vue'

export const downloadPermission: InjectionKey<boolean> = Symbol('downloadPermission')

export function useDownloadPermission() {
  return inject(downloadPermission, true)
}
