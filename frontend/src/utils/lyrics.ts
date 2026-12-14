export interface LyricWord {
  time: number
  duration: number
  text: string
}

export interface LyricLine {
  time: number
  text: string
  translation: string
  duration?: number
  words?: LyricWord[]
}

interface TimedLine {
  time: number
  text: string
  order: number
}

function parseTimestamp(minutes: string, seconds: string, fraction = ''): number {
  const fractionalMilliseconds = fraction
    ? Number((fraction + '00').slice(0, 3))
    : 0
  return Number(minutes) * 60_000 + Number(seconds) * 1_000 + fractionalMilliseconds
}

function parseTimedLines(source: string): TimedLine[] {
  const lines: TimedLine[] = []
  let order = 0

  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim()
    const timestamps = Array.from(line.matchAll(/\[(\d+):(\d{1,2})(?:[.:](\d{1,3}))?\]/g))
    if (!timestamps.length) continue

    const text = line.replace(/\[(\d+):(\d{1,2})(?:[.:](\d{1,3}))?\]/g, '').trim()
    for (const timestamp of timestamps) {
      lines.push({
        time: parseTimestamp(timestamp[1], timestamp[2], timestamp[3]),
        text,
        order: order++,
      })
    }
  }

  return lines.sort((left, right) => left.time - right.time || left.order - right.order)
}

/** Parse YRC line and word timing; all timestamps remain milliseconds. */
export function parseYrc(source: string): LyricLine[] {
  const rows: LyricLine[] = []

  for (const rawLine of source.split(/\r?\n/)) {
    const lineMatch = rawLine.match(/^\[(\d+),(\d+)\]/)
    if (!lineMatch || Number(lineMatch[2]) <= 0) continue

    const body = rawLine.slice(lineMatch[0].length)
    const markerPattern = /\((\d+),(\d+),(-?\d+)\)/g
    const markers: Array<{ time: number; duration: number; start: number; index: number }> = []
    let marker: RegExpExecArray | null
    while ((marker = markerPattern.exec(body)) !== null) {
      markers.push({
        time: Number(marker[1]),
        duration: Number(marker[2]),
        start: markerPattern.lastIndex,
        index: marker.index,
      })
    }

    const words = markers.map((item, index) => ({
      time: item.time,
      duration: item.duration,
      text: body.slice(item.start, markers[index + 1]?.index ?? body.length),
    })).filter((word) => word.text.length > 0)
    const text = words.map((word) => word.text).join('')
    if (!text.trim() || !words.some((word) => word.duration > 0)) continue

    rows.push({
      time: Number(lineMatch[1]),
      duration: Number(lineMatch[2]),
      text,
      translation: '',
      words,
    })
  }

  return rows.sort((left, right) => left.time - right.time)
}

/** Merge LRC lyric and translation tracks by their millisecond timestamps. */
export function mergeLyrics(lyric: string, translation = ''): LyricLine[] {
  const translations = new Map<number, string>()
  for (const line of parseTimedLines(translation)) {
    if (line.text && !translations.has(line.time)) {
      translations.set(line.time, line.text.replace(/\//g, ''))
    }
  }

  return parseTimedLines(lyric).map(({ time, text }) => ({
    time,
    text,
    translation: translations.get(time) || '',
  }))
}

/** Prefer word-timed YRC rows, falling back to timestamped LRC rows. */
export function getLyricLines(lyric: string, translation = '', yrc = ''): LyricLine[] {
  const translatedLrc = mergeLyrics(lyric, translation)
  const translationRows = parseTimedLines(translation)
    .map((line) => ({ ...line, text: line.text.replace(/\//g, '') }))
  const wordTimed = parseYrc(yrc)

  if (wordTimed.length) {
    return wordTimed.map((line) => {
      const nearest = translationRows.reduce<TimedLine | undefined>((best, candidate) => {
        const delta = Math.abs(candidate.time - line.time)
        return delta <= 120 && (!best || delta < Math.abs(best.time - line.time)) ? candidate : best
      }, undefined)
      return { ...line, translation: nearest?.text || '' }
    })
  }

  return translatedLrc
}

export function getCurrentLyricIndex(lines: LyricLine[], time: number): number {
  let low = 0
  let high = lines.length - 1
  let current = -1

  while (low <= high) {
    const middle = Math.floor((low + high) / 2)
    if (lines[middle].time <= time) {
      current = middle
      low = middle + 1
    } else {
      high = middle - 1
    }
  }

  return current
}

export function getPlainLyrics(source: string): string {
  return source.split(/\r?\n/)
    .map((line) => line.replace(/\[\d{1,2}:\d{1,2}(?:[.:]\d+)?\]/g, '').trim())
    .filter(Boolean)
    .join('\n')
}
