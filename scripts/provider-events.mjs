// Provider events never cross the browser boundary. Only forward text in
// the first top-level "message" value, not tool input or analysis events.
export function messagePrefix(raw) {
  const text = raw
    .slice(0, 12000)
    .match(/^\s*(?:```(?:json)?\s*)?\{\s*"message"\s*:\s*"((?:[^"\\]|\\["\\/bfnrt]|\\u[\da-fA-F]{4})*)/)
  if (!text) return ''
  let value
  try {
    value = JSON.parse('"' + text[1] + '"').slice(0, 1600)
  } catch {
    return ''
  }
  const trimmed = value.replace(/[\ud800-\udbff]$/, '')
  return trimmed.isWellFormed() ? trimmed : ''
}

export function codexEvents(notify) {
  let line = '',
    answer,
    finished = false
  function accept(s) {
    if (!s.trim()) return
    const event = JSON.parse(s)
    if (event.type === 'turn.failed' || event.type === 'error') throw Error('Codex unavailable')
    if (event.type === 'turn.started') notify?.()
    if (event.type === 'turn.completed') finished = true
    if (event.type !== 'item.updated' && event.type !== 'item.completed') return
    const item = event.item
    if (item?.type !== 'agent_message' || typeof item.text !== 'string' || item.phase === 'commentary') return
    if (event.type === 'item.completed') answer = item.text
    notify?.(item.text)
  }
  return {
    push(chunk) {
      const lines = (line + chunk).split('\n')
      line = lines.pop()
      for (const s of lines) accept(s)
    },
    end() {
      accept(line)
      if (!finished || !answer) throw Error('Codex did not finish')
      return answer
    },
  }
}

export function claudeEvents(notify) {
  let text = ''
  return (msg) => {
    if (msg.type !== 'stream_event') return
    const event = msg.event
    if (event.type === 'message_start') {
      text = ''
      notify?.()
    }
    if (event.type === 'content_block_delta' && event.delta.type === 'text_delta' && text.length < 12000) {
      text = (text + event.delta.text).slice(0, 12000)
      notify?.(text)
    }
  }
}
