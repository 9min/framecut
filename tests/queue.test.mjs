import test from 'node:test'
import assert from 'node:assert/strict'
import { RenderQueue, maxJobs, reserved, needsSaving } from '../src/render-queue.ts'
function rig() {
  let peak = 0,
    active = 0
  const runs = []
  const q = new RenderQueue(() => {
    active++
    peak = Math.max(peak, active)
    const worker = {
      postMessage(req) {
        this.input = req
      },
      terminate() {
        active--
      },
      send(data) {
        this.onmessage({ data })
      },
    }
    runs.push(worker)
    return worker
  })
  const add = (projectId = 'private', estimate = 800) =>
    q.add(
      {
        p: { id: projectId },
        files: { one: new Blob(['original']) },
        format: 'mp4',
        span: { a: 1, b: 10 },
        checkAudio: true,
      },
      { estimate, name: 'private-file.mp4', revision: 42, mime: 'video/mp4', summary: 'private summary' },
    )
  const read = (id) => q.get().jobs.find((j) => j.id === id)
  return { q, add, read, runs, peak: () => peak }
}
test('single renderer ignores canceled worker events and continues after errors or retries', () => {
  const { q, add, read, runs, peak } = rig()
  const a = add(),
    b = add(),
    c = add()
  const first = runs[0].input
  assert.equal(runs.length, 1)
  runs[0].send({ progress: 0.5 })
  assert.equal(read(a).progress, 0.5)
  q.move(c, -1)
  q.cancel(a)
  assert.equal(read(c).status, 'rendering')
  runs[0].send({ buffer: new ArrayBuffer(12) })
  runs[0].onerror({ message: 'late failure' })
  assert.equal(read(a).status, 'canceled')
  assert.equal(read(b).status, 'waiting')
  assert.equal(read(c).status, 'rendering')
  q.retry(a)
  runs[1].send({ error: 'unsupported H.264' })
  assert.equal(read(c).error, 'unsupported H.264')
  assert.equal(read(b).status, 'rendering')
  q.remove(b)
  q.pause(true)
  runs[2].send({ buffer: new ArrayBuffer(8), before: { truePeak: -1 } })
  assert.equal(read(b).receipt.source, read(b).file)
  assert.equal(read(b).receipt.frames, 9)
  assert.equal(read(b).receipt.before.truePeak, -1)
  assert.equal(read(a).status, 'waiting')
  q.retry(c)
  q.pause(false)
  assert.equal(runs[3].input, first)
  runs[3].onmessageerror()
  assert.equal(read(a).status, 'failed')
  const f = new Blob(['abc'])
  runs[4].send({ file: f })
  assert.equal(read(c).file, f)
  assert.equal(peak(), 1)
  assert.equal(reserved(q.get().jobs), 811)
  assert.ok(needsSaving(q.get().jobs))
  q.downloaded(b)
  q.downloaded(c)
  assert.ok(!needsSaving(q.get().jobs))
})
test('queue bounds memory, isolates per-project status, and releases space on removal', () => {
  const { q, add } = rig()
  q.pause(true)
  const a = add('own', 512 * 1024 ** 2)
  assert.throws(() => add(), /512MiB/)
  q.remove(a)
  q.pause(true)
  add('own')
  for (let i = 1; i < maxJobs; i++) add()
  assert.throws(() => add(), /최대/)
  const view = JSON.parse(JSON.stringify(q.status('own')))
  assert.equal(view.jobs.length, 1)
  assert.equal(q.status('unrelated'), undefined)
  assert.equal(view.paused, true)
  assert.deepEqual(Object.keys(view.jobs[0]).sort(), ['id', 'progress', 'revision', 'status'])
  assert.ok(!JSON.stringify(view).includes('private'))
  for (const job of q.get().jobs) q.remove(job.id)
  assert.deepEqual(q.get(), { jobs: [], paused: false })
})
test('worker startup failures do not stall subsequent tasks and progress notifications are bounded', () => {
  let tries = 0,
    worker,
    updates = 0
  const q = new RenderQueue(() => {
    if (++tries === 1) throw Error('offline')
    if (tries === 2)
      return {
        postMessage() {
          throw Error('missing source')
        },
        terminate() {},
      }
    worker = { postMessage() {}, terminate() {} }
    return worker
  })
  q.pause(true)
  for (let i = 0; i < 3; i++) q.add({ p: { id: 'x' } }, { estimate: 1 })
  q.pause(false)
  assert.deepEqual(
    q.get().jobs.map((j) => j.status),
    ['failed', 'failed', 'rendering'],
  )
  const unsubscribe = q.subscribe(() => updates++)
  for (let n = 0; n < 9000; n++) worker.onmessage({ data: { progress: n / 9000 } })
  unsubscribe()
  assert.ok(updates <= 100)
  worker.onerror({ message: 'decoder' })
  assert.equal(q.get().jobs.at(-1).error, 'decoder')
})

test('preview holds one worker and defers the next, independently of a manual queue stop', () => {
  const { q, add, runs, read } = rig()
  const first = add(),
    second = add()
  q.preview(true)
  assert.deepEqual(runs[0].input, { previewHold: true })
  assert.equal(read(first).previewHold, true)
  q.setPriority(false)
  assert.equal(read(first).previewHold, undefined)
  assert.deepEqual(runs[0].input, { previewHold: false })
  q.setPriority(true)
  runs[0].send({ file: new Blob(['png']) })
  assert.equal(read(first).previewHold, undefined)
  assert.equal(runs.length, 1)
  q.pause(true)
  q.preview(false)
  assert.equal(read(second).status, 'waiting')
  q.pause(false)
  assert.equal(read(second).status, 'rendering')
  q.preview(true)
  q.cancel(second)
  assert.equal(read(second).previewHold, undefined)
  q.retry(second)
  assert.equal(read(second).status, 'waiting')
  q.preview(false)
  assert.equal(runs.length, 3)
})
