import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit, validate } from '../src/model.ts'
import { applyPath, maskRegion, maskSource } from '../src/mask-path.ts'
import { follower, reference, trackRegion } from '../src/track-region.ts'
import { plan, schemas } from '../src/commands.ts'
import { analysisRequest } from '../src/analyze.ts'

function project() {
  const p = blank()
  const a = { id: 'a', name: 'A.mp4', kind: 'video', frames: 300, hasSound: true }
  p.assets = [a]
  p.clips = [clip(a, 0), clip(undefined, 2, 'T1')]
  return edit(p, { type: 'adjustment', a: 30, b: 180 })
}
const region = { x: 50, y: 50, width: 16, height: 30 }
const width = 240,
  height = 120
function subject(x, y, exposure = 1) {
  const pixels = new Uint8Array(width * height).fill(20)
  for (let j = -14; j <= 14; j++)
    for (let i = -17; i <= 17; i++)
      pixels[(y + j) * width + x + i] = Math.round(
        (120 + 80 * Math.sin(i * j * 1.38 + i * 51 + j * 9.8)) * exposure,
      )
  return pixels
}
test('mask follows a target in both directions, keeps a step at the anchor and survives trims and split', async () => {
  let p = project()
  const c = p.clips.at(-1)
  assert.equal(maskSource(p, c).clips.length, 1)
  const spans = [],
    progress = []
  async function* read(a, b) {
    spans.push([a, b])
    for (let i = a; i < b; i++)
      yield subject(120 + i - 100, 60 + Math.round(10 * Math.sin((i - 100) / 9)), i > 110 ? 0.75 : 1)
  }
  const { ops, tracking } = await trackRegion(c, region, 'round', 100, width, height, read, (v) =>
    progress.push(v),
  )
  assert.equal(tracking.checked, 150)
  assert.ok(tracking.score > 0.99 && tracking.keys < 90)
  assert.ok(ops[0].points.some((p) => p.frame === 100))
  assert.deepEqual(spans, [
    [100, 180],
    [40, 100],
    [30, 40],
  ])
  assert.equal(progress.at(-1), 1)
  const input = { ...ops[0], pixelSize: 36 }
  p = plan(p, [input]).project
  assert.throws(() => plan(p, [input]), /교체/)
  assert.throws(
    () => plan(p, [{ ...input, replace: true, points: [input.points[1], input.points[0]] }]),
    /시간순/,
  )
  assert.throws(() => plan(p, [{ ...input, id: p.clips[0].id }]), /조정 레이어/)
  const after = edit(p, { type: 'split', id: c.id, frame: 75 })
  const q = validate(JSON.parse(JSON.stringify(after)))
  for (let i = 30; i < 180; i++) {
    const upper = q.clips.find((x) => x.adjustment && i >= x.start && i < x.start + x.len)
    assert.equal(upper.grade.pixelSize, 36)
    const pos = maskRegion(upper, i)
    assert.ok(Math.abs((pos.x * width) / 100 - (120 + i - 100)) < 0.81)
    assert.ok(Math.abs((pos.y * height) / 100 - (60 + Math.round(10 * Math.sin((i - 100) / 9)))) < 0.81)
  }
  const locked = { ...p, locks: { V2: true } }
  assert.throws(() => plan(locked, [{ ...input, replace: true }]), /잠/)
  assert.throws(() => maskSource(locked, c), /잠/)
  assert.throws(() => applyPath(c, { ...input, width: 0 }), /영역/)
})
test('flat, lost and non-unique targets do not yield a guessed path', async () => {
  const p = project(),
    c = p.clips.at(-1)
  const flat = new Uint8Array(width * height)
  assert.throws(() => reference(flat, width, height, region), /명암/)
  assert.throws(() => reference(flat, width, height, { ...region, x: 0 }), /화면/)
  const repeat = flat.map((_, i) => (i % 4) * 60)
  const ref = reference(repeat, width, height, region)
  assert.equal(follower(ref)(repeat, 30), undefined)
  async function* lost(a, b) {
    for (let i = a; i < b; i++) yield i === 75 ? flat : subject(120, 60)
  }
  const run = (clip, anchor) => trackRegion(clip, region, 'ellipse', anchor, width, height, lost, () => {})
  await assert.rejects(run(c, 100), /75프레임/)
  await assert.rejects(run(c, 31), /75프레임/)
  await assert.rejects(run(c, 0), /기준/)
  await assert.rejects(run({ ...c, len: 1801 }, 30), /60초/)
  assert.deepEqual(analysisRequest('마스크 추적'), { type: 'trackMask' })
  const base = { projectId: 'p', revision: 0, clipId: 'layer' }
  assert.equal(
    schemas.editor_analyze.safeParse({ ...base, analysis: { type: 'trackMask', region, frame: 10 } }).success,
    true,
  )
  assert.equal(
    schemas.editor_analyze.safeParse({
      ...base,
      analysis: { type: 'trackMask', region: { ...region, x: -1 } },
    }).success,
    false,
  )
})
