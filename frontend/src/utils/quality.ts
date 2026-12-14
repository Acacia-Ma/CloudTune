export const qualityOptions = [
  { value: 'standard', label: '标准音质' },
  { value: 'exhigh', label: '极高音质' },
  { value: 'lossless', label: '无损音质' },
  { value: 'hires', label: 'Hi-Res' },
  { value: 'sky', label: '沉浸环绕声' },
  { value: 'jyeffect', label: '高清环绕声' },
  { value: 'jymaster', label: '超清母带' },
  { value: 'vivid', label: '臻音全景声' },
  { value: 'dolby', label: '杜比全景声' },
]

const QUALITY_NAMES: Record<string, string> = {
  standard: '标准音质',
  exhigh: '极高音质',
  lossless: '无损音质',
  jyeffect: '高清环绕声',
  sky: '沉浸环绕声',
  hires: 'Hi-Res音质',
  jymaster: '超清母带',
  vivid: '臻音全景声',
  dolby: '杜比全景声',
}

export function getQualityName(level: string): string {
  return Object.hasOwn(QUALITY_NAMES, level) ? QUALITY_NAMES[level] : level
}

export function isUnsupportedAv3a(type?: string | null, audio?: HTMLAudioElement | null): boolean {
  return type?.toLowerCase() === 'av3a'
    && !(audio ?? document.createElement('audio')).canPlayType('audio/mp4; codecs="av3a"')
}
