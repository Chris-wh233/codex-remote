const CODEX_MARKER = '<title>Codex Web</title>'
const MAXIMUM_BODY_BYTES = 64 * 1024

export function isHealthyCodexResponse(status, body) {
  return status >= 200
    && status < 400
    && String(body ?? '').toLowerCase().includes(CODEX_MARKER.toLowerCase())
}

async function readLimitedBody(response) {
  if (!response.body) return ''
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let total = 0
  let body = ''
  try {
    while (total < MAXIMUM_BODY_BYTES) {
      const { done, value } = await reader.read()
      if (done) break
      const remaining = MAXIMUM_BODY_BYTES - total
      const chunk = value.subarray(0, remaining)
      total += chunk.byteLength
      body += decoder.decode(chunk, { stream: true })
      if (chunk.byteLength < value.byteLength) break
    }
    body += decoder.decode()
    return body
  } finally {
    if (total >= MAXIMUM_BODY_BYTES) await reader.cancel().catch(() => {})
  }
}

export async function probeEndpoint(endpoint, timeoutMs = 15_000) {
  const startedAt = Date.now()
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const target = new URL(endpoint)
    target.pathname = '/'
    target.search = `watchdog=${Date.now()}`
    const response = await fetch(target, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'cache-control': 'no-cache, no-store',
        'user-agent': 'CodexAppWatchdog/2.0',
      },
    })
    const body = await readLimitedBody(response)
    const success = isHealthyCodexResponse(response.status, body)
    return {
      success,
      status: response.status,
      elapsedMs: Date.now() - startedAt,
      detail: success ? 'Codex Web 页面可达' : `HTTP ${response.status} 或页面标记不匹配`,
    }
  } catch (error) {
    return {
      success: false,
      status: null,
      elapsedMs: Date.now() - startedAt,
      detail: error?.name === 'AbortError' ? '连接超时' : error.message,
    }
  } finally {
    clearTimeout(timeout)
  }
}
