import test from 'node:test'
import assert from 'node:assert/strict'
import { FrameSteps, stepPlan } from '../src/stepping.ts'
import { blank, clip } from '../src/model.ts'
import { setImmediate as settle } from 'node:timers/promises'

const source = (id = 'A', scale = 1) => ({
  kind: 'video',
  frames: 300,
  id,
  width: 1920 * scale,
  height: 1080 * scale,
})
function monitor() {
  const alive = new Set(),
    spans = [],
    held = new Set()
  let peak = 0
  const bank = {
    holdPreview() {
      const t = {}
      held.add(t)
      return () => assert.ok(held.delete(t), 'released preview twice')
    },
  }
  async function* read(p, bank, start, end) {
    spans.push([start, end])
    for (let index = start; index < end; index++) {
      const item = {
        index,
        clip: p.clips[0]?.id,
        close() {
          assert.ok(alive.delete(item), 'double close ' + index)
        },
      }
      alive.add(item)
      peak = Math.max(alive.size, peak)
      yield item
    }
  }
  const p = blank()
  p.assets = [source()]
  p.clips = [clip(p.assets[0], 0)]
  const clean = async () => {
    await settle()
    assert.equal(held.size, 0)
    assert.equal(alive.size, 0)
  }
  return { p, bank, read, clean, spans, peak: () => peak }
}

test('a full step window follows each direction across two refills and releases every sample', async () => {
  for (const dir of [-1, 1]) {
    const { p, bank, read, clean, spans, peak } = monitor(),
      steps = new FrameSteps(read)
    for (let k = 0; k < 61; k++) {
      const f = dir > 0 ? k : 60 - k
      const picture = await steps.take(p, bank, f, dir, 61)
      assert.equal(picture.index, f)
      picture.close()
    }
    assert.equal(spans.length, dir === 1 ? 3 : 16)
    assert.ok(peak() <= 7)
    await clean()
  }
})
test('a reversal, gap, edit and proxy swap cannot reuse a stale decoder', async () => {
  const { p, bank, read, clean, spans } = monitor(),
    steps = new FrameSteps(read)
  const get = async (i, d, doc = p) => {
    const frame = await steps.take(doc, bank, i, d, 300)
    assert.equal(frame.index, i)
    assert.equal(frame.clip, doc.clips[0].id)
    frame.close()
  }
  await get(20, 1)
  await get(21, 1)
  assert.equal(spans.length, 1)
  await get(42, 1)
  bank.proxy = { files: {} }
  await get(43, 1)
  const changed = { ...p, clips: [clip(p.assets[0], 0)] }
  await get(44, 1, changed)
  await get(43, -1, changed)
  assert.deepEqual(spans, [
    [20, 44],
    [42, 66],
    [43, 67],
    [44, 68],
    [40, 44],
  ])
  steps.reset()
  steps.reset()
  await clean()
})
test('a canceled pending seek, failed read and idle expiry release the preview reader', async (t) => {
  const { p, bank, read, clean } = monitor()
  const { promise, resolve } = Promise.withResolvers()
  const slow = new FrameSteps(async function* (...args) {
    await promise
    yield* read(...args)
  })
  const pending = slow.take(p, bank, 10, 1, 300)
  slow.reset()
  resolve()
  assert.equal(await pending, undefined)
  await clean()
  const broken = new FrameSteps(async function* (...args) {
    yield* read(...args.slice(0, 3), 8)
    throw Error('decoder failed')
  })
  assert.equal(await broken.take(p, bank, 10, -1, 300), undefined)
  await clean()
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const steps = new FrameSteps(read)
  const frame = await steps.take(p, bank, 19, -1, 300)
  frame.close()
  t.mock.timers.tick(560)
  await clean()
})
test('steps keep adjacent transition handles and visible captions, and bound video memory by lane', () => {
  const { p, bank } = monitor()
  const a = p.assets[0],
    b = source('B', 2)
  p.assets = [a, b]
  const cuts = Array.from({ length: 9000 }, (_, i) => ({ ...clip(a, 30 * i), len: 30 }))
  cuts[49].exit = { target: cuts[50].id, frames: 12, kind: 'dissolve' }
  cuts[50].exit = { target: cuts[51].id, frames: 12, kind: 'dissolve' }
  const title = clip(undefined, 1500),
    audio = clip(a, 1500, 'A1')
  p.clips = [...cuts, title, audio]
  const plan = stepPlan(p, bank, 1500, 1524)
  assert.deepEqual(plan.view.clips, [cuts[49], cuts[50], cuts[51], title])
  assert.equal(plan.prefetch, 3)
  const heavy = clip(b, 1500, 'V2')
  const extra = { ...p, clips: [...p.clips, heavy] }
  assert.equal(stepPlan(extra, bank, 1500, 1524), undefined)
  assert.equal(stepPlan({ ...extra, muted: { V1: true } }, bank, 1500, 1524).prefetch, 1)
  bank.proxy = { files: { B: {} } }
  assert.ok(stepPlan(extra, bank, 1500, 1524))
  assert.equal(stepPlan({ ...p, clips: [{ ...heavy, sequence: 'inside' }] }, bank, 1500, 1524), undefined)
})
