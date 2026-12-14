import type { LyricFile } from './lyricExport'
import type { Track } from '../types/music'
import { createZip, type ZipFile } from './zip.ts'

export const MAX_COLLECTION_ZIP_BYTES = 100 * 1024 * 1024
export const MAX_COLLECTION_TRACKS = 30

const MIME_EXTENSIONS: Record<string, string> = {
  flac: 'flac',
  'x-flac': 'flac',
  m4a: 'm4a',
  'x-m4a': 'm4a',
  mp4: 'mp4',
  mpeg: 'mp3',
  mp3: 'mp3',
  aac: 'aac',
  wav: 'wav',
  ogg: 'ogg',
  opus: 'opus',
  jpeg: 'jpg',
  jpg: 'jpg',
  png: 'png',
  webp: 'webp',
}

export function getFileExtension(mimeType: string): string {
  const subtype = mimeType.split('/').pop()?.split(';')[0]?.toLowerCase() || ''
  return MIME_EXTENSIONS[subtype] || 'audio'
}

export function safeFilename(name: string): string {
  const cleaned = (name || 'music')
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim()
    .replace(/[. ]+$/g, '')
    .slice(0, 180)
  return cleaned || 'music'
}

export function getTrackFilename(track: Track, mimeType: string): string {
  const artist = track.artists || track.artist_string
  const title = artist ? `${artist} - ${track.name}` : track.name
  return `${safeFilename(title)}.${getFileExtension(mimeType)}`
}

export function formatTrackFilename(
  track: Track,
  mimeType: string,
  mode: string = 'server',
): string {
  const extension = getFileExtension(mimeType)
  const artist = track.artists || track.artist_string || ''
  const stem = mode === 'artist-name' && artist
    ? `${artist} - ${track.name}`
    : mode === 'name-artist' && artist
      ? `${track.name} - ${artist}`
      : track.name
  return `${safeFilename(stem)}.${extension}`
}

export async function createSingleSongArchive(
  song: { id: string | number; name: string; ar_name: string; al_name: string; pic: string; url: string; lyric: string; tlyric: string },
  audio: Blob,
  lyricFile?: LyricFile,
  filenameMode = 'server',
  serverFilename?: string | null,
): Promise<Blob> {
  const audioFilename = serverFilename || formatTrackFilename({ id: song.id, name: song.name, artists: song.ar_name }, audio.type, filenameMode)
  const files: ZipFile[] = [{
    name: safeFilename(audioFilename),
    data: await audio.arrayBuffer(),
  }]
  if (lyricFile?.content) {
    files.push({ name: `${safeFilename(song.name)}${lyricFile.extension}`, data: new TextEncoder().encode(lyricFile.content).buffer })
  }
  if (song.pic) {
    try {
      const cover = await fetch(song.pic, { mode: 'cors' })
      if (cover.ok) {
        const image = await cover.blob()
        files.push({ name: `${safeFilename(song.name)}.${getFileExtension(image.type)}`, data: await image.arrayBuffer() })
      }
    } catch { /* A cross-origin cover is optional. */ }
  }
  const info = [`歌曲：${song.name}`, `歌手：${song.ar_name}`, `专辑：${song.al_name}`, `音源：${song.url}`].join('\n')
  files.push({ name: '歌曲信息.txt', data: new TextEncoder().encode(info).buffer })
  return createZip(files)
}

export function uniqueZipFilename(track: Track, mimeType: string, usedNames: Set<string>, mode = 'artist-name', serverFilename?: string | null): string {
  const filename = mode === 'server' && serverFilename
    ? safeFilename(serverFilename.replace(/^.*[\\/]/, ''))
    : formatTrackFilename(track, mimeType, mode)
  const extensionIndex = filename.lastIndexOf('.')
  const stem = filename.slice(0, extensionIndex)
  const extension = filename.slice(extensionIndex)
  const identity = safeFilename(String(track.id))
  let candidate = `${stem} [${identity}]${extension}`
  let suffix = 2

  while (usedNames.has(candidate.toLowerCase())) {
    candidate = `${stem} [${identity}] (${suffix})${extension}`
    suffix += 1
  }
  usedNames.add(candidate.toLowerCase())
  return candidate
}

export interface CollectionArchiveResult {
  packedTracks: Track[]
  archive: Blob
  fileCount: number
  failedCount: number
  sizeLimitReached: boolean
  trackLimitReached: boolean
}

export type TrackDownloadResult = Blob | { blob: Blob; filename?: string | null }

export async function createCollectionArchive(
  tracks: readonly Track[],
  quality: string,
  metadataFields: readonly string[],
  downloadTrack: (id: string | number, quality: string, metaFields: string[]) => Promise<TrackDownloadResult>,
  maxBytes = MAX_COLLECTION_ZIP_BYTES,
  filenameMode = 'artist-name',
  onProgress?: (track: Track, index: number, total: number) => void,
  onFailure?: (track: Track, error: unknown) => void,
  shouldStop?: () => boolean,
): Promise<CollectionArchiveResult> {
  if (maxBytes < 0) throw new RangeError('批量压缩大小限制必须大于或等于零')

  const packedTracks: Track[] = []
  const selectedTracks = tracks.slice(0, MAX_COLLECTION_TRACKS)
  const files: ZipFile[] = []
  const usedNames = new Set<string>()
  let totalBytes = 0
  let failedCount = 0
  let sizeLimitReached = false

  for (const [index, track] of selectedTracks.entries()) {
    if (shouldStop?.()) break
    onProgress?.(track, index + 1, selectedTracks.length)
    try {
      const downloaded = await downloadTrack(track.id, quality, [...metadataFields])
      const audio = downloaded instanceof Blob ? downloaded : downloaded.blob
      const serverFilename = downloaded instanceof Blob ? null : downloaded.filename
      if (totalBytes + audio.size > maxBytes) {
        sizeLimitReached = true
        break
      }

      files.push({
        name: uniqueZipFilename(track, audio.type, usedNames, filenameMode, serverFilename),
        data: await audio.arrayBuffer(),
      })
      packedTracks.push(track)
      totalBytes += audio.size
    } catch (error) {
      onFailure?.(track, error)
      failedCount += 1
    }
  }

  if (!files.length) {
    throw new Error(sizeLimitReached ? '歌曲超过批量压缩限制，请取消勾选超限歌曲并单独下载音频' : '批量下载失败，请稍后重试')
  }

  return {
    packedTracks,
    archive: createZip(files),
    fileCount: files.length,
    failedCount,
    sizeLimitReached,
    trackLimitReached: tracks.length > selectedTracks.length,
  }
}
