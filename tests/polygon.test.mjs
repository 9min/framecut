import assert from 'node:assert/strict'
import test from 'node:test'
import { blank, clip, edit, validate } from '../src/model.ts'
import { polygonSpace, polygonIssue, translatePolygon } from '../src/polygon.ts'
import { maskReplacement, applyPath } from '../src/mask-path.ts'
import { parseCommands } from '../src/quick.ts'
import { viewRequest } from '../src/view-commands.ts'
import { plan } from '../src/commands.ts'
const p = blank()
p.assets = [{ id: 'one', name: 'one', kind: 'video', width: 720, height: 1280, frames: 120, hasSound: true }]
const c = clip(p.assets[0], 0)
p.clips = [c]
const id = c.id
const points = [
  { x: 10, y: 80 },
  { x: 50, y: 10 },
  { x: 90, y: 80 },
  { x: 50, y: 50 },
]
const patch = (polygon) => ({ type: 'grade', id, patch: { polygon } })
test('a concave polygon survives archive and splits. Other matte shapes replace it', () => {
  const q = edit(p, patch(points))
  const inverted = edit(q, { type: 'grade', id, patch: { invertMask: true, feather: 18 } })
  const r = validate(JSON.parse(JSON.stringify(inverted)))
  assert.deepEqual(r.clips[0].grade, { polygon: points, invertMask: true, feather: 18 })
  const clear = edit(r, patch(null))
  assert.equal(clear.clips[0].grade.invertMask, undefined)
  const split = edit(r, { type: 'split', id, frame: 36 })
  assert.deepEqual(split.clips[1].grade.polygon, points)
  const ellipse = parseCommands(r, id, 0, '타원 마스크').project
  assert.equal(ellipse.clips[0].grade.polygon, undefined)
  assert.equal(parseCommands(r, id, 0, '마스크 해제').project.clips[0].grade.polygon, undefined)
  assert.throws(() => edit(edit(p, { type: 'lock', lane: 'V1' }), patch(points)), /잠겨/)
  const camera = edit(p, { type: 'adjustment', a: 0, b: 80, preset: 'mono' }).clips.find((x) => x.adjustment)
  const layer = { ...camera, grade: { polygon: points } }
  assert.equal(maskReplacement(layer), true)
  const track = {
    type: 'maskPath',
    id: layer.id,
    shape: 'ellipse',
    width: 20,
    height: 30,
    points: [{ x: 30, y: 20, frame: 4 }],
  }
  assert.throws(() => applyPath(layer, track), /교체/)
  assert.equal(applyPath(layer, { ...track, replace: true }).grade.polygon, undefined)
})
test('reject crossing and repeated vertices, tiny regions, out of range or oversized input', () => {
  for (const vertices of [
    [],
    [...points, points[0]],
    points.slice(0, 2),
    [
      { x: 1, y: 2 },
      { x: 3, y: 4 },
      { x: 5, y: 6 },
    ],
    [
      { x: 0, y: 0 },
      { x: 100, y: 99 },
      { x: 0, y: 100 },
      { x: 100, y: 0 },
    ],
    [...points, { x: 300, y: 90 }],
    [...points, { x: Infinity, y: 10 }],
    Array(65).fill(points[0]),
  ]) {
    assert.ok(polygonIssue(vertices))
    assert.throws(() => edit(p, patch(vertices)))
  }
  assert.throws(() => edit(p, { type: 'grade', id, patch: { polygon: points, matte: 'ellipse' } }))
  assert.ok(!polygonIssue(points))
})
test('cropped camera, adjustment and rotated coordinates invert at different canvas sizes', () => {
  for (const angle of [-171, 0, 56.7, 90])
    for (const [w, h] of [
      [960, 540],
      [1080, 1920],
      [1024, 1024],
      [3840, 2160],
    ]) {
      const target = {
        ...c,
        angle,
        x: -14,
        y: 18,
        scale: 135,
        grade: { crop: { left: 20, top: 25, right: 6, bottom: 0 } },
      }
      for (const source of [p.assets[0], undefined]) {
        const space = polygonSpace(target, 4, w, h, source)
        for (const point of points) {
          const screen = space.screen(point)
          assert.deepEqual(space.local(screen.x, screen.y), point)
        }
      }
    }
  assert.deepEqual(
    translatePolygon(points, 100, -90),
    points.map(({ x, y }) => ({ x: x + 10, y: y - 10 })),
  )
})
test('local and agent edits use the same ordered, bounded coordinates', () => {
  const text = '다각형 마스크 10,80 50,10 90,80 50,50'
  const result = parseCommands(p, id, 10, text).project
  assert.deepEqual(result.clips[0].grade.polygon, points)
  assert.match(plan(p, [patch(points)]).changes[0], /다각형 마스크 4점/)
  assert.throws(() => parseCommands(p, id, 10, '다각형 마스크 10,5 2,6 9'))
  assert.deepEqual(viewRequest('다각형 마스크 열기'), { type: 'open_panel', name: 'polygon' })
})
