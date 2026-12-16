import type { ReportDownload } from '../api/music'

export class TemporaryDownloadError extends Error {}

const delays = [1500, 3000, 6000, 12000]

export async function retryDownload<T>(stage: string, replayable: boolean, report: ReportDownload | undefined,
  run: (attempt: number) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await run(attempt)
    } catch (error) {
      if (!replayable) throw error
      const network = error instanceof TypeError || (error instanceof DOMException && error.name === 'AbortError')
      if (!network && !(error instanceof TemporaryDownloadError)) throw error
      const reason = error instanceof TemporaryDownloadError ? error.message : '网络连接中断'
      if (attempt >= delays.length) {
        throw new TemporaryDownloadError(stage + '失败，已重试 ' + attempt + ' 次\n' + reason)
      }
      const delay = delays[attempt]
      report?.({ label: stage + '遇到 ' + (reason.match(/\d{3}/)?.[0] || '连接中断') +
        '，' + delay / 1000 + ' 秒后重试 (' + (attempt + 1) + '/' + delays.length + ')' })
      await new Promise(resolve => setTimeout(resolve, delay))
    }
  }
}
