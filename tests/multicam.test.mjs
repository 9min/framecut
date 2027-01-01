import assert from 'node:assert/strict'
import test from 'node:test'
import { blank, clip, edit } from '../src/model.ts'
import { cameraGrid, cameraRun, switchAt } from '../src/multicam.ts'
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
