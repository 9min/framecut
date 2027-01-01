import assert from 'node:assert/strict'
import test from 'node:test'
import { ProxyBatch } from '../src/proxy-batch.ts'
import { viewRequest } from '../src/view-commands.ts'
const a = { id: 'a', frames: 90 },
  b = { id: 'b', frames: 30 },
  c = { id: 'c', frames: 30 }
test('proxy batch runs one job at a time, skips duplicates and isolates broken sources', async () => {
  const queue = new ProxyBatch(),
    calls = []
  let active = 0,
    seen = 0
  const unsubscribe = queue.subscribe(() => seen++)
  const state = await queue.run([a, a, b, c], async (asset, _, progress) => {
    assert.equal(++active, 1)
    calls.push(asset.id)
    assert.equal(queue.stage(), asset.id)
    progress(0.5)
    if (asset === a) assert.equal(queue.read().overall, 0.3)
    await Promise.resolve()
    active--
    if (asset === b) throw Error('bad source')
  })
  unsubscribe()
  assert.ok(seen > 3)
  assert.equal(queue.stage(), '')
  assert.deepEqual(calls, ['a', 'b', 'c'])
  assert.deepEqual(state.completed, ['a', 'c'])
  assert.deepEqual(state.errors, { b: 'bad source' })
  assert.equal(state.overall, 1)
  assert.deepEqual(viewRequest('프록시 관리 열기'), { type: 'open_panel', name: 'proxy' })
})
test('canceling retains completed work and ignores late results after restart', async () => {
  const q = new ProxyBatch(),
    waiting = Promise.withResolvers(),
    ready = Promise.withResolvers()
  const old = q.run([a, b, c], async (asset, signal, report) => {
    assert.notEqual(asset, c)
    if (asset === b) {
      ready.resolve(signal)
      await waiting.promise
      report(1)
      throw Error('late error')
    }
  })
  const signal = await ready.promise
  assert.equal(await q.run([a], () => assert.fail()), undefined)
  q.cancel()
  assert.ok(signal.aborted)
  assert.deepEqual(q.read().completed, ['a'])
  const good = await q.run([c], async () => {})
  waiting.resolve()
  await old
  assert.deepEqual(q.read(), good)
  assert.deepEqual(good.completed, ['c'])
  assert.deepEqual(good.errors, {})
})
