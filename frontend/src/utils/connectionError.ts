// The API can wrap a requests/urllib3 transport error in a translated message.
const connectionPatterns = [
  /failed to fetch|networkerror|network error|^load failed$/i,
  /newconnectionerror|nameResolutionError|failed to establish a new connection|connection (?:refused|reset|aborted)|remoteDisconnected/i,
  /timed? ?out|ECONN(?:REFUSED|RESET)|ENOTFOUND|EAI_AGAIN|WinError (?:10013|10060|10061)/i,
  /(?:连接|网络)(?:失败|超时|中断)|请求超时/,
]

export function isConnectionError(message: string): boolean {
  return connectionPatterns.some(pattern => pattern.test(message))
}

export const connectionErrorTitle = '暂时连不上网易云音乐'

export function describeFailure(message: string) {
  const separator = message.indexOf('\n错误类别：')
  const title = separator < 0 ? message : message.slice(0, separator)
  const connection = title.startsWith(connectionErrorTitle) || isConnectionError(title)
  const detail = separator < 0 ? (connection ? message : '') : message.slice(separator + 1)
  return { title: connection ? connectionErrorTitle : title, detail, connection }
}
