import assert from 'node:assert/strict'
import test from 'node:test'
import { blank, clip, edit } from '../src/model.ts'
import { cameraGrid, cameraRun, switchAt, activeCamera, cutIndex, switchBounds } from '../src/multicam.ts'
import { plan } from '../src/commands.ts'
import { parseCommands } from '../src/quick.ts'
const p = blank()
p.assets = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id, kind: 'video', frames: 300, hasSound: true }))
const c = { ...clip(p.assets[0], 40), offset: 20, len: 200, fadeIn: { a: 20, b: 90 } }
p.clips = [c]
const angles = p.assets.map((a, i) => ({ id: a.id, delta: [0, 7, -40, 25][i] }))
const cuts = [40, 80, 90, 110].map((frame, i) => ({ frame, camera: i + 1 }))
const op = { type: 'multicam', id: c.id, angles, cuts }
test('camera cuts round-trip with trims and source time, adjacent grades remain independent', () => {
  const q = plan(p, [op]).project
  assert.deepEqual(
    q.clips.map((x) => [x.asset, x.offset, x.len, x.visual?.id]),
    [
      ['a', 20, 40, undefined],
      ['a', 60, 10, 'b'],
      ['a', 70, 20, 'c'],
      ['a', 90, 130, 'd'],
    ],
  )
  assert.deepEqual(cameraRun(q, q.clips[1]).cuts, cuts)
  const r = edit(q, { type: 'change', id: q.clips[2].id, patch: { gain: -1 } })
  assert.equal(cameraRun(r, r.clips[0]).run.length, 2)
  const t = edit(q, { ...op, cuts: [cuts[0]] })
  assert.equal(t.clips.length, 1)
  assert.deepEqual(t.clips[0].fadeIn, c.fadeIn)
  const g = cameraGrid(p, c, 240, angles)
  assert.deepEqual(
    g.clips.map((x) => [x.start, x.offset, x.muted]),
    [
      [40, 20, false],
      [40, 27, true],
      [60, 0, true],
      [40, 45, true],
    ],
  )
})
test('camera switch is atomic, bounds-checked and respects locks', () => {
  assert.throws(() => edit({ ...p, locks: { V1: true } }, op), /잠겨/)
  for (const bad of [
    [],
    cuts.slice(1),
    [cuts[0], cuts[0]],
    [{ frame: 40, camera: 3 }],
    [{ frame: 40, camera: 5 }],
    [...cuts, { frame: 240, camera: 2 }],
  ])
    assert.throws(() => edit(p, { ...op, cuts: bad }))
  assert.throws(() => edit(p, { ...op, angles: [angles[0], angles[0]] }))
  assert.deepEqual(switchAt(cuts, 80, 1), [cuts[0], ...cuts.slice(2)])
  assert.deepEqual(
    parseCommands(p, c.id, 60, '멀티캠 2번\n4초에 카메라 1번으로 전환').project.clips.map((x) => x.start),
    [40, 60, 120],
  )
})

test('rolling changes a boundary while retaining clip IDs, offsets, master audio and total duration', () => {
  const q = edit(p, op)
  const shot = q.clips[1]
  const roll = { type: 'cameraRoll', id: shot.id, frame: 83, delta: 3 }
  const r = plan(q, [roll]).project
  assert.deepEqual(
    r.clips.map((x) => x.id),
    q.clips.map((x) => x.id),
  )
  assert.deepEqual(
    r.clips.map((x) => [x.start, x.offset, x.len]),
    [
      [40, 20, 43],
      [83, 63, 7],
      [90, 70, 20],
      [110, 90, 130],
    ],
  )
  for (const x of r.clips) {
    assert.equal(x.asset, c.asset)
    assert.deepEqual(x.fadeIn, c.fadeIn)
  }
  assert.deepEqual(parseCommands(q, shot.id, 83, '멀티캠 전환점 +3프레임').project, r)
  const replace = { type: 'cameraReplace', id: shot.id, frame: 88, camera: 1 }
  const replaced = plan(r, [replace]).project
  assert.deepEqual(
    replaced.clips.map((x) => x.start),
    [40, 90, 110],
  )
  assert.deepEqual(
    parseCommands(q, shot.id, 85, '멀티캠 전환점 +3프레임\n멀티캠 현재 컷 1번으로 교체').project,
    replaced,
  )
  assert.throws(() => edit({ ...q, locks: { V1: true } }, roll), /잠겨/)
  for (const patch of [
    { delta: -40 },
    { delta: 10 },
    { delta: 0 },
    { frame: 240 },
    { frame: 40 },
    { frame: 39 },
    { delta: 1.5 },
  ])
    assert.throws(() => edit(q, { ...roll, ...patch }))
  assert.throws(() => edit(q, { ...replace, frame: 45, camera: 3 }), /원본 구간/)
  assert.throws(() => edit(p, { ...roll, id: c.id }), /먼저/)
})
test('roll handles respect signed source offsets, adjacent cuts and edge transitions', () => {
  const media = new Map(p.assets.map((a) => [a.id, a]))
  const parts = [
    { frame: 40, camera: 1 },
    { frame: 80, camera: 3 },
    { frame: 110, camera: 4 },
  ]
  assert.equal(switchBounds(parts, 0, c, 240, angles, media), null)
  assert.deepEqual(switchBounds(parts, 1, c, 240, angles, media), { min: 60, max: 109 })
  assert.deepEqual(switchBounds(parts, 1, c, 240, angles, media, 33), { min: 73, max: 109 })
  assert.deepEqual(switchBounds(parts, 2, c, 240, angles, media, 0, 17), { min: 81, max: 223 })
  media.set('c', { ...media.get('c'), frames: 41 })
  assert.deepEqual(switchBounds(parts, 2, c, 240, angles, media), { min: 81, max: 101 })
})
test('3,000 cuts include exact frame boundaries under binary search', () => {
  const cuts = Array.from({ length: 3000 }, (_, i) => ({ frame: 60 + 3 * i, camera: 1 + (i % 4) }))
  for (let f = 0; f <= 9080; f++) {
    const i = Math.max(-1, Math.min(2999, Math.floor((f - 60) / 3)))
    assert.equal(cutIndex(cuts, f), i)
    assert.equal(activeCamera(cuts, f), cuts[i]?.camera ?? 1)
  }
})
