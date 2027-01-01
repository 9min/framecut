import assert from 'node:assert/strict'
import test from 'node:test'
import { blank, clip, edit, validate } from '../src/model.ts'
import { savedMaskPath, maskRegion, applyPath } from '../src/mask-path.ts'
import { plan } from '../src/commands.ts'
import { pose } from '../src/motion.ts'
const p = blank()
p.assets = [{ id: 'one', kind: 'video', name: 'one', frames: 180 }]
p.clips = [clip(p.assets[0], 0)]
const q = edit(p, { type: 'adjustment', a: 10, b: 130, preset: 'mono' })
const base = q.clips.find((c) => c.adjustment)
const layer = {
  ...base,
  grade: {
    polygon: [
      { x: 30, y: 5 },
      { x: 65, y: 30 },
      { x: 22, y: 72 },
    ],
    feather: 10,
  },
}
const op = {
  type: 'maskPath',
  shape: 'polygon',
  id: base.id,
  width: 20,
  height: 30,
  points: [
    { x: 10, y: 20, frame: 10 },
    { x: 60, y: 40, frame: 70 },
    { x: 42, y: 90, frame: 129 },
  ],
}
const moved = { ...layer, ...applyPath(layer, op) }
test('reopen a trimmed mask, keep its hidden keys and pin both sides to the original samples', () => {
  const cut = { ...moved, start: 28, offset: moved.offset + 18, len: 76 }
  const path = savedMaskPath(cut)
  assert.ok(path.keepOutside)
  assert.deepEqual(
    path.points.map((p) => p.frame),
    [28, 70, 103],
  )
  const project = { ...q, clips: q.clips.map((c) => (c.id === cut.id ? cut : c)) }
  const edited = plan(project, [path])
  assert.match(edited.changes[0], /잘라낸 구간/)
  const reopened = validate(JSON.parse(JSON.stringify(edited.project))).clips.find((c) => c.adjustment)
  assert.equal(reopened.motion.length, 5)
  assert.deepEqual(reopened.grade.polygon, moved.grade.polygon)
  assert.deepEqual(reopened.motion[0], moved.motion[0])
  assert.deepEqual(reopened.motion.at(-1), moved.motion.at(-1))
  for (let f = 28; f < 104; f++) {
    const a = maskRegion(moved, f),
      b = maskRegion(reopened, f)
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-8)
  }
  const changed = {
    ...cut,
    ...applyPath(cut, { ...path, points: path.points.map((p) => (p.frame === 70 ? { ...p, x: 35 } : p)) }),
  }
  assert.equal(maskRegion(changed, 70).x, 35)
  const extended = { ...changed, offset: moved.offset, start: moved.start, len: moved.len }
  for (const f of [10, 19, 28, 103, 114, 129]) {
    const a = pose(moved, f),
      b = pose(extended, f)
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-8)
  }
})
test('a single-frame slice gets one center, unrelated zoom, fade, curves and hidden motion are protected', () => {
  const path = savedMaskPath({ ...moved, len: 1, offset: moved.offset + 11 })
  assert.equal(path.points.length, 1)
  for (const patch of [{ scale: 90 }, { opacity: 11 }, { angle: 7 }, { curve: 'hold' }, { x: 68 }]) {
    const other = { ...moved, motion: [{ ...moved.motion[0], ...patch }, ...moved.motion.slice(1)] }
    assert.equal(savedMaskPath(other), undefined)
    assert.throws(() => applyPath(other, { ...op, replace: true, keepOutside: true }), /기존 마스크 경로/)
  }
  assert.equal(savedMaskPath(layer), undefined)
  assert.throws(() => applyPath(moved, { ...op, keepOutside: true }), /교체/)
})
test('paths leave room for hidden keyframes and never silently remove older keys', () => {
  const full = {
    ...moved,
    len: 2010,
    offset: 1,
    motion: [
      { ...moved.motion[0], frame: 0 },
      { ...moved.motion.at(-1), frame: 2011 },
    ],
  }
  const path = savedMaskPath(full)
  assert.ok(path.keepOutside)
  const points = Array.from({ length: 1999 }, (_, i) => ({ frame: full.start + i, x: 50, y: 50 }))
  assert.throws(() => applyPath(full, { ...path, points }), /2,000/)
  assert.equal(applyPath(full, { ...path, points: points.slice(1) }).motion.length, 2000)
})
