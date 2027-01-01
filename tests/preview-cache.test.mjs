import test from 'node:test'
import assert from 'node:assert/strict'
import { PreviewCache, previewSettings, rangeBudget } from '../src/preview-cache.ts'
import { blank, clip, reusePictures } from '../src/model.ts'
import { viewRequest } from '../src/view-commands.ts'
import { transport } from '../src/commands.ts'

function rig() {
  const p = blank()
  p.clips = [{ ...clip(undefined, 0), len: 3900 }]
  const workers = []
  const cache = new PreviewCache(() => {
    const worker = {
      sent: [],
      postMessage(d) {
        this.sent.push(d)
      },
      terminate() {
        this.closed = true
      },
      send(data) {
        this.onmessage({ data })
      },
    }
    workers.push(worker)
    return worker
  })
  const range = { a: 10, b: 75 },
    render = () => cache.render(p, {}, range, 540, 60)
  return { workers, p, cache, render }
}
test('one bounded picture cache with a validated nonempty interval', () => {
  const { p } = rig()
  for (const span of [
    undefined,
    { a: -1, b: 9 },
    { a: 0.5, b: 9 },
    { a: 10, b: 10 },
    { a: 0, b: 4000 },
    { a: 0, b: 3601 },
  ]) {
    assert.throws(() => previewSettings(p, span, 360, 30))
  }
  assert.throws(() => previewSettings(p, { a: 0, b: 3600 }, 1080, 60), /128MiB/)
  assert.equal(previewSettings(p, { a: 100, b: 3700 }, 360, 60).bitrateMbps, 3.6)
  assert.equal(rangeBudget, 134217728)
})
test('cancel, replace and finish release workers and reject late results', () => {
  const { workers, p, cache, render } = rig()
  let events = 0
  const stop = cache.subscribe(() => events++)
  render()
  const w = workers[0]
  assert.equal(w.sent[0].picturesOnly, true)
  assert.equal(w.sent[0].fps, 60)
  w.send({ progress: 0.217 })
  w.send({ progress: 0.219 })
  assert.equal(events, 2)
  cache.hold(true)
  cache.hold(true)
  cache.hold(false)
  assert.deepEqual(w.sent.slice(1), [{ previewHold: true }, { previewHold: false }])
  render()
  assert.equal(w.closed, true)
  w.send({ buffer: new ArrayBuffer(16) })
  assert.equal(cache.get().state, 'rendering')
  workers[1].send({ error: 'unsupported' })
  assert.equal(cache.get().state, 'failed')
  assert.equal(workers[1].closed, true)
  render()
  cache.clear()
  workers[2].send({ buffer: new ArrayBuffer(20) })
  assert.equal(cache.get(), undefined)
  stop()
  render()
  workers[3].send({ buffer: new ArrayBuffer(9) })
  assert.equal(cache.get().bytes, 9)
  assert.equal(workers[3].closed, true)
  workers[3].send({ error: 'expired' })
  assert.ok(cache.match(p, 0.5, 540, true))
})
test('only identical picture edits can reuse the strip, and an obsolete read cannot remove a newer result', () => {
  const { workers, p, cache, render } = rig()
  render()
  workers[0].send({ buffer: new ArrayBuffer(5) })
  const old = cache.match(p, 0.5, 540, true)
  assert.equal(old.file.size, 5)
  assert.deepEqual(old.span, { a: 10, b: 75 })
  assert.ok(!cache.match(p, 1, 540, true))
  assert.ok(!cache.match(p, 0.5, 360, true))
  assert.ok(!cache.match(p, 0.5, 540, false))
  assert.ok(!cache.match({ ...p }, 0.5, 540, true))
  const audio = reusePictures(p, { ...p })
  cache.keep(audio, 540, 60)
  assert.ok(cache.match(audio, 0.5, 540, true))
  render()
  workers[1].send({ buffer: new ArrayBuffer(8) })
  old.failed()
  assert.equal(cache.get().bytes, 8)
  cache.keep({ ...p }, 540, 60)
  assert.equal(cache.get(), undefined)
  render()
  cache.keep(p, 720, 60)
  assert.equal(workers[2].closed, true)
  assert.equal(cache.get(), undefined)
})
test('quick commands request a marked range only and do not take file paths', () => {
  assert.deepEqual(transport.parse(viewRequest('구간 미리 렌더')), {
    type: 'preview_render_range',
    action: 'build',
  })
  assert.equal(viewRequest('선택 구간 사전 렌더링 지우기').action, 'clear')
  assert.equal(
    transport.safeParse({ type: 'preview_render_range', action: 'build', path: 'a' }).success,
    false,
  )
})
