import type { SongDetails } from '../types/music'

export type LyricExportFormat = 'lrc' | 'srt'

function parseRows(source: string): Array<{ milliseconds: number; text: string }> {
  const rows: Array<{ milliseconds: number; text: string }> = []
  for (const rawLine of source.split(/\r?\n/)) {
    const stamps = Array.from(rawLine.matchAll(/\[(\d+):(\d{1,2})(?:[.:](\d{1,3}))?\]/g))
    const text = rawLine.replace(/\[(\d+):(\d{1,2})(?:[.:](\d{1,3}))?\]/g, '').trim()
    for (const stamp of stamps) {
      const fraction = (stamp[3] || '').padEnd(3, '0').slice(0, 3)
      rows.push({ milliseconds: Number(stamp[1]) * 60_000 + Number(stamp[2]) * 1_000 + Number(fraction), text })
    }
  }
  return rows.sort((left, right) => left.milliseconds - right.milliseconds)
}

function srtTime(milliseconds: number): string {
  const total = Math.max(0, milliseconds)
  const hours = Math.floor(total / 3_600_000)
  const minutes = Math.floor((total % 3_600_000) / 60_000)
  const seconds = Math.floor((total % 60_000) / 1_000)
  const millis = total % 1_000
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')},${String(millis).padStart(3, '0')}`
}

export interface LyricFile {
  content: string
  extension: '.lrc' | '.srt' | '.txt'
}

export function buildLyricFile(song: SongDetails, format: LyricExportFormat): LyricFile {
  const source = song.lyric || ''
  const rows = parseRows(source)
  if (!rows.some(row => row.text)) return { content: source.trim() ? source : '', extension: '.txt' }
  if (format === 'lrc') return { content: source, extension: '.lrc' }
  const cues = rows.map((row, index) => {
    const end = rows[index + 1]?.milliseconds ?? row.milliseconds + 5_000
    return `${index + 1}\n${srtTime(row.milliseconds)} --> ${srtTime(end)}\n${row.text}`
  })
  return { content: cues.join('\n\n'), extension: '.srt' }
}
