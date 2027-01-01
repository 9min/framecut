import test from 'node:test'
import assert from 'node:assert/strict'
import { RenderQueue } from '../src/render-queue.ts'
import { transport } from '../src/commands.ts'
import { viewRequest } from '../src/view-commands.ts'
import { outputRates, videoTicks } from '../src/output-rates.ts'
import { movieClock, movieIndex, movieSeek, editPosition } from '../src/movie-proof.ts'
test('all eight output rates seek to their own picture and stay inside a trimmed edit', () => {
  for (const fps of outputRates) {
    for (const length of [1, 2, 93, 600, 180001]) {
      const clock = movieClock(fps, { a: 210, b: 210 + length })
      for (let i = 0; i < clock.count; i += length > 600 ? 113 : 1) {
        const pts = Math.round(((i * clock.ticks) / videoTicks) * 1e6) / 1e6
        assert.equal(movieIndex(clock, pts), i)
        assert.equal(movieIndex(clock, movieSeek(clock, i)), i)
        assert.equal(editPosition(clock, i), 210 + Math.floor((i * clock.ticks) / 4000))
      }
      assert.ok(editPosition(clock, clock.count - 1) < 210 + length)
      assert.equal(movieIndex(clock, 1e12), clock.count - 1)
    }
  }
})
test('only completed single MP4s expose local viewing for the requesting project', () => {
  let worker
  const q = new RenderQueue(() => (worker = { postMessage() {}, terminate() {} }))
  const original = { id: 'local' }
  for (const [format, editions] of [['mp4'], ['mp4', ['clean']], ['wav'], ['png']]) {
    const id = q.add(
      { p: original, files: {}, format, editions, span: { a: 120, b: 180 }, fps: 59.94 },
      { estimate: 1, name: 'private', summary: 'private', revision: 13, mime: 'video/mp4' },
      false,
      original,
    )
    assert.throws(() => q.proof('local', id))
    worker.onmessage({ data: { file: new Blob(['private']) } })
    if (id > 1) assert.throws(() => q.proof('local', id))
  }
  const data = JSON.parse(JSON.stringify(q.status('local')))
  assert.deepEqual(data.jobs[0].movie, { fps: 59.94, frames: 120 })
  assert.ok(!JSON.stringify(data).includes('private'))
  assert.ok(!JSON.stringify(data).includes('origin'))
  assert.throws(() => q.proof('another', 1))
  assert.throws(() => q.proof('local', 1, 121))
  assert.deepEqual(q.proof('local', 1, 120), { id: 1, frame: 120 })
  assert.equal(q.get().jobs[0].origin.deref(), original)
  q.remove(1)
  assert.throws(() => q.proof('local', 1))
})
test('open local output without accepting media paths, autoplay, or an invalid frame', () => {
  const v = viewRequest('출력 결과 2번 61번째 프레임 확인')
  assert.deepEqual(transport.parse(v), { type: 'preview_render', job: 2, frame: 61 })
  assert.deepEqual(viewRequest('렌더 4번 보기'), { type: 'preview_render', job: 4 })
  for (const fields of [{ job: 0 }, { frame: 0 }, { path: '/movies' }, { play: true }])
    assert.equal(transport.safeParse({ ...v, ...fields }).success, false)
})
