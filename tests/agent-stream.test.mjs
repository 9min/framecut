import assert from 'node:assert/strict'
import test from 'node:test'
import { readAgentResponse } from '../src/agent-stream.ts'
import { codexEvents, claudeEvents, messagePrefix } from '../scripts/provider-events.mjs'

const answer = { message: '늦은 컷 "가을"\n🍁와 \\ 표시', operations: [] }
test('provider previews expose only a leading, complete JSON string prefix', () => {
  const serialized = JSON.stringify(answer)
  let previous = ''
  for (let i = 0; i <= serialized.length; i++) {
    const next = messagePrefix(serialized.slice(0, i))
    assert.ok(next.startsWith(previous) && answer.message.startsWith(next))
    previous = next
  }
  assert.equal(previous, answer.message)
  assert.equal(messagePrefix('{"message":"가\\uB098\\ud83c\\udf41\\u0'), '가나🍁')
  assert.equal(messagePrefix('{"operations":[{"message":"internal"}],"message":"ok"}'), '')
  assert.equal(messagePrefix('{"message":"공개","extra":"untrusted"}'), '공개')
  assert.equal(messagePrefix('{"message":"' + 'x'.repeat(9000)).length, 1600)
  assert.equal(messagePrefix('```json\n{"message":"바다"'), '바다')
})

test('Codex JSON lines ignore all non-answer content and require a completed turn', () => {
  const events = []
  const feed = codexEvents((s) => events.push(s))
  const rows = [
    { type: 'turn.started' },
    { type: 'item.completed', item: { type: 'reasoning', text: 'secret' } },
    { type: 'item.completed', item: { type: 'command_execution', text: 'ignore' } },
    { type: 'item.completed', item: { type: 'agent_message', phase: 'commentary', text: 'ignore' } },
    { type: 'item.completed', item: { type: 'agent_message', text: JSON.stringify(answer) } },
    { type: 'turn.completed', usage: {} },
  ]
    .map(JSON.stringify)
    .join('\n')
  for (const part of rows) feed.push(part)
  assert.deepEqual(JSON.parse(feed.end()), answer)
  assert.deepEqual(events, [undefined, JSON.stringify(answer)])
  const incomplete = codexEvents()
  incomplete.push(rows.slice(0, rows.lastIndexOf('\n')))
  assert.throws(() => incomplete.end())
  assert.throws(() => codexEvents().push('{"type":"turn.failed"}\n'))
})
test('Claude forwards only text deltas, resetting on a new message', () => {
  const parts = []
  const send = claudeEvents((s) => parts.push(s))
  const add = (type, text) =>
    send({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type, text } } })
  send({ type: 'stream_event', event: { type: 'message_start' } })
  add('thinking_delta', 'ignore')
  add('input_json_delta', 'ignore')
  add('text_delta', 'one')
  add('text_delta', ' two')
  send({ type: 'stream_event', event: { type: 'message_start' } })
  add('text_delta', 'final')
  assert.deepEqual(parts, [undefined, 'one', 'one two', undefined, 'final'])
})
test('fragmented UTF-8 delivers one final answer, rejects failed, clipped and duplicate responses', async () => {
  const start = { type: 'started' },
    part = { type: 'delta', text: '🍁한글' },
    end = { type: 'reply', data: answer }
  const rows = (...items) => items.map((x) => JSON.stringify(x) + '\n').join('')
  const stream = (raw) => {
    const bytes = new TextEncoder().encode(raw)
    return new Response(
      new ReadableStream({
        start(ctrl) {
          for (const b of bytes) ctrl.enqueue(Uint8Array.of(b))
          ctrl.close()
        },
      }),
      { headers: { 'content-type': 'application/x-ndjson; charset=utf-8' } },
    )
  }
  const ctrl = new AbortController()
  const previews = []
  const read = (raw) => readAgentResponse(stream(raw), (p) => previews.push(p.text), ctrl.signal)
  assert.deepEqual(await read(rows(start, part, end)), answer)
  assert.deepEqual(previews, ['', '🍁한글'])
  for (const raw of [
    rows(part, end),
    rows(start, part),
    rows(start, { type: 'error' }),
    rows(start, end).trim(),
    rows(start, end, end),
    rows(start, end, part),
    rows(start, { type: 'delta', text: 'x'.repeat(1601) }, end),
  ]) {
    await assert.rejects(read(raw))
  }
  assert.deepEqual(await readAgentResponse(Response.json(answer), () => {}, ctrl.signal), answer)
  ctrl.abort()
  await assert.rejects(read(rows(start, end)))
})
