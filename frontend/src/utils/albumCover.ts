export const defaultSleeve = '/assets/album-sleeve.svg'

// Keep opaque/signed URLs untouched. NetEase album images support a sized
// rendition of the same image on multiple public artwork hosts.
export function albumCovers(...sources: (string | undefined)[]) {
  const candidates = new Map<string, string>()
  for (const raw of sources) {
    if (!raw) continue
    let url: URL
    try { url = new URL(raw) } catch {
      candidates.set(raw, raw)
      continue
    }
    if (!/^https?:$/.test(url.protocol) || !/^p\d+\.music\.126\.net$/.test(url.host) ||
        url.username || url.password || [...url.searchParams.keys()].some(k => k !== 'param')) {
      candidates.set(raw, raw)
      continue
    }
    url.protocol = 'https:'
    url.searchParams.delete('param')
    for (const host of [url.hostname, 'p3.music.126.net', 'p4.music.126.net']) {
      url.hostname = host
      candidates.set(url.href + '?param=800y800', url.href)
    }
  }
  return Array.from(candidates, ([preview, full]) => ({ preview, full }))
}
