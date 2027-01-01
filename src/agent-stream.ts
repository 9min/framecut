export type AgentProgress = { status: 'started' | 'writing' | 'checking'; text: string }

// Require exactly one final reply. A disconnect, truncated line, error or
// trailing event must never turn streamed text into an executable proposal.
export async function readAgentResponse(
  response: Response,
  receive: (p: AgentProgress) => void,
  signal: AbortSignal,
) {
  if (!response.ok || !response.headers.get('content-type')?.startsWith('application/x-ndjson')) {
    const data = await response.json()
    if (!response.ok) throw Error(data.error || '연결에 실패했습니다.')
    return data
  }
  const reader = response.body?.getReader()
  const invalid = () => Error('응답을 끝까지 확인하지 못했습니다. 다시 요청하세요.')
  if (!reader) throw invalid()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let line = '',
    bytes = 0,
    text = '',
    result: unknown,
    complete = false,
    started = false
  function accept(raw: string) {
    if (!raw.trim()) return
    if (complete) throw invalid()
    let event
    try {
      event = JSON.parse(raw)
    } catch {
      throw invalid()
    }
    if (event?.type === 'error') throw Error('제안을 확인할 수 없습니다. 공급자 인증과 사용량을 확인하세요.')
    if (!started) {
      if (event?.type !== 'started') throw invalid()
      started = true
      receive({ status: 'started', text })
    } else if (
      event?.type === 'delta' &&
      typeof event.text === 'string' &&
      event.text.length &&
      text.length + event.text.length <= 1600
    ) {
      text += event.text
      receive({ status: 'writing', text })
    } else if (event?.type === 'writing' || event?.type === 'checking') {
      receive({ status: event.type, text })
    } else if (event?.type === 'reply' && event.data && typeof event.data === 'object') {
      result = event.data
      complete = true
    } else throw invalid()
  }
  try {
    for (;;) {
      signal.throwIfAborted()
      const { value, done } = await reader.read()
      signal.throwIfAborted()
      if (done) break
      bytes += value.byteLength
      if (bytes > 1024 * 1024) throw invalid()
      const rows = (line + decoder.decode(value, { stream: true })).split('\n')
      line = rows.pop()!
      for (const row of rows) accept(row)
    }
    line += decoder.decode()
    if (line.trim() || !complete) throw invalid()
    return result
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
