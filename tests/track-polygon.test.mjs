import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit, validate } from '../src/model.ts'
import { applyPath, maskRegion, maskReplacement } from '../src/mask-path.ts'
import { polygonSpace } from '../src/polygon.ts'
import { outlineBox, insideOutline } from '../src/track-outline.ts'
import { reference, follower } from '../src/track-region.ts'
import { plan } from '../src/commands.ts'
const polygon = [
  { x: 50, y: 10 },
  { x: 90, y: 50 },
  { x: 50, y: 90 },
  { x: 10, y: 50 },
]
const p = blank()
p.assets = [{ id: 'one', kind: 'video', name: 'one', frames: 120 }]
p.clips = [clip(p.assets[0], 0)]
const q = edit(p, { type: 'adjustment', a: 0, b: 120, preset: 'mono' })
const id = q.clips.find((c) => c.adjustment).id
const source = edit(q, {
  type: 'grade',
  id,
  patch: { polygon, crop: { left: 10, right: 30, top: 15, bottom: 35 }, invertMask: true, feather: 9 },
})
const layer = source.clips.find((c) => c.id === id)
test('a traced polygon fits the same pixels at the anchor and retains feather, inversion and relative coordinates', () => {
  const { x, y, width, height } = maskRegion(layer, 60)
  assert.deepEqual([x, y, width, height], [40, 40, 48, 40])
  const op = {
    type: 'maskPath',
    shape: 'polygon',
    id,
    width,
    height,
    points: [
      { x, y, frame: 60 },
      { x: x + 12, y: y - 5, frame: 90 },
    ],
  }
  const { project, changes } = plan(source, [op])
  assert.match(changes[0], /다각형 유지/)
  const moved = validate(JSON.parse(JSON.stringify(project))).clips.find((c) => c.id === id)
  assert.deepEqual(maskRegion(moved, 90), { x: 52, y: 35, width, height })
  assert.equal(moved.grade.feather, 9)
  assert.equal(moved.grade.invertMask, true)
  assert.equal(maskReplacement(layer, 'polygon'), false)
  assert.equal(maskReplacement(moved, 'polygon'), true)
  assert.throws(() => applyPath(layer, { ...op, shape: 'ellipse' }), /교체/)
  assert.throws(
    () =>
      applyPath(
        q.clips.find((c) => c.id === id),
        op,
      ),
    /다각형/,
  )
  for (const [w, h] of [
    [960, 540],
    [720, 1280],
    [3840, 2160],
  ]) {
    const before = polygonSpace(layer, 60, w, h)
    const after = polygonSpace(moved, 60, w, h)
    for (const [i, point] of polygon.entries()) {
      const a = before.screen(point),
        b = after.screen(moved.grade.polygon[i])
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-8)
    }
  }
})
test('polygon matching excludes a stronger static texture in the corners', () => {
  const outline = outlineBox(polygon).shape
  assert.equal(insideOutline(outline, 8, 8), false)
  assert.equal(insideOutline(outline, 50, 50), true)
  const w = 160,
    h = 100
  const image = (offset) =>
    Uint8Array.from({ length: w * h }, (_, i) => {
      const x = (i % w) - 80 - offset,
        y = Math.floor(i / w) - 50
      if (Math.abs(x) + Math.abs(y) <= 20) return 128 + 44 * Math.sin(x * y * 1.7 + x * 15 + y * 42)
      return Math.sin(i * 33.417) > 0 ? 255 : 0
    })
  const region = { x: 50, y: 50, width: 25, height: 40 }
  const target = reference(image(0), w, h, region, outline)
  for (const i of target.offsets) {
    const y = Math.round(i / w),
      x = i - y * w
    assert.ok(Math.abs(x) + Math.abs(y) <= 20)
  }
  const next = follower(target)
  for (const n of [1, 2, 3, 4]) {
    const sample = next(image(3 * n), n)
    assert.deepEqual([sample?.x, sample?.y], [80 + n * 3, 50])
  }
  const sliver = [
    { x: 0, y: 0 },
    { x: 100, y: 99.9 },
    { x: 100, y: 100 },
  ]
  assert.throws(() => reference(image(0), w, h, region, sliver), /비교 가능한 점/)
})
