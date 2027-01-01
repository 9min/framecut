import test from 'node:test'
import assert from 'node:assert/strict'
import { reviewFrames } from '../src/shuttle.ts'
import { transport } from '../src/commands.ts'
import { viewRequest, describeView } from '../src/view-commands.ts'
import { blank } from '../src/model.ts'

function samples() {
  const alive = new Set(),
    spans = []
  let peak = 0
  async function* read(a, b) {
    spans.push([a, b])
    for (let f = a; f < b; f++) {
      const item = {
        index: f,
        close() {
          assert.ok(alive.delete(item), 'double release ' + f)
        },
      }
      alive.add(item)
      peak = Math.max(peak, alive.size)
      yield item
    }
  }
  return { read, alive, spans, peak: () => peak }
}
test('shuttle windows follow exact direction and speed, including single-frame and partial ranges', async () => {
  for (const speed of [-4, -2, -1, 2, 4])
    for (const len of [1, 2, 3, 4, 5, 12, 13, 14, 15, 16, 17, 29, 37]) {
      const a = 21,
        b = a + len
      for (const start of [a, Math.floor((a + b) / 2), b - 1]) {
        const { read, alive, peak, spans } = samples(),
          ctrl = new AbortController(),
          expected = [],
          actual = []
        const edge = speed < 0 ? a : b - 1
        for (let i = start; i >= a && i < b; i += speed) expected.push(i)
        if (expected.at(-1) !== edge) expected.push(edge)
        for await (const f of reviewFrames(read, start, { a, b }, speed, false, ctrl.signal)) {
          actual.push(f.index)
          f.close()
        }
        assert.deepEqual(actual, expected)
        assert.equal(alive.size, 0)
        assert.ok(peak() <= 4)
        assert.ok(spans.every(([left, right]) => left >= a && right <= b && left < right))
      }
    }
})
test('wraps inside the edit range and releases unread and delayed pictures on cancel', async () => {
  for (const [speed, from, expect] of [
    [-2, 14, [14, 12, 10, 16, 14, 12, 10, 16]],
    [4, 11, [11, 15, 16, 10, 14, 16, 10, 14]],
  ]) {
    const { read, alive } = samples(),
      ctrl = new AbortController(),
      show = []
    for await (const f of reviewFrames(read, from, { a: 10, b: 17 }, speed, true, ctrl.signal)) {
      show.push(f.index)
      f.close()
      if (show.length === expect.length) ctrl.abort()
      if (show.length > expect.length) assert.fail('reading after cancel')
    }
    assert.deepEqual(show, expect)
    assert.equal(alive.size, 0)
  }
  const { read, alive } = samples(),
    ctrl = new AbortController()
  const iter = reviewFrames(read, 20, { a: 0, b: 21 }, -1, false, ctrl.signal)
  const f = (await iter.next()).value
  await iter.return()
  assert.equal(alive.size, 1)
  f.close()
  assert.equal(alive.size, 0)
  const late = reviewFrames(read, 20, { a: 0, b: 21 }, -4, false, ctrl.signal)
  const pending = late.next()
  ctrl.abort()
  assert.equal((await pending).done, true)
  assert.equal(alive.size, 0)
})
test('read failures release all buffered samples and do not fabricate a new playhead position', async () => {
  const { read, alive } = samples()
  async function* bad(start, end) {
    yield* read(start, end)
    throw Error('decoder failed')
  }
  const frames = reviewFrames(bad, 10, { a: 0, b: 16 }, -1, false, new AbortController().signal)
  await assert.rejects(frames.next(), /decoder failed/)
  assert.equal(alive.size, 0)
})
test('speed requests are explicit and mute is visible before the review', () => {
  const p = blank()
  for (const [text, speed] of [
    ['역방향 재생', -1],
    ['역방향 4배속 재생', -4],
    ['역2배 재생', -2],
    ['정방향 2배속 재생', 2],
    ['4배속 재생', 4],
  ]) {
    const op = viewRequest(text)
    assert.deepEqual(op, { type: 'play', speed })
    assert.ok(transport.safeParse(op).success)
    assert.match(describeView(op, p, 0), /음소거/)
  }
  for (const bad of [0, 1.25, 3, -3, '1', 8, null])
    assert.ok(!transport.safeParse({ type: 'play', speed: bad }).success)
  assert.deepEqual(viewRequest('재생'), { type: 'play' })
  assert.equal(viewRequest('역방향 3배속 재생'), undefined)
})
