import { blank, clip, samePictures } from '../src/model.ts'
import { cameraGrid } from '../src/multicam.ts'
import { listenGrid, listenOptions } from '../src/camera-listen.ts'
import { audioPlan } from '../src/audio-plan.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
const project = blank()
project.assets = ['a', 'b', 'c', 'd'].map((id) => ({
  id,
  name: id,
  kind: 'video',
  frames: 350,
  hasSound: id !== 'd',
}))
const first = { ...clip(project.assets[0], 10), len: 240, offset: 40 }
const angles = [
  { id: 'a', delta: 0 },
  { id: 'b', delta: -60 },
  { id: 'c', delta: 2, drift: { a: 40, b: 279, change: -6 } },
  { id: 'd', delta: 0 },
]
const grid = cameraGrid(project, first, 250, angles)
const listen = (mic, cuts) => listenGrid(grid, first, 250, angles, mic, cuts)
const audio = (p) =>
  audioPlan(p, 10, 250)
    .block(10, 250)
    .map((x) => x.clip)
test('solo monitoring keeps the picture stream and uses only the recorded interval, with drift', () => {
  const options = listenOptions(project, first, 250, angles)
  assert.equal(options[1].span.start, 30)
  assert.equal(options[3].span, undefined)
  const b = listen(2),
    c = listen(3)
  assert.ok(samePictures(grid, b) && samePictures(b, c))
  assert.deepEqual(
    audio(b).map((x) => [x.start, x.offset, x.len]),
    [[30, 0, 220]],
  )
  assert.deepEqual(
    audio(c).map((x) => [x.asset, x.clock.lo, x.clock.hi]),
    [['c', 42, 42 + 240 * (1 - 6 / 239)]],
  )
  assert.equal(audio(listen(0)).length, 0)
  assert.equal(audio(listen(4)).length, 0)
  assert.deepEqual(
    audio(grid).map((c) => c.asset),
    ['a'],
  )
  assert.equal(grid.clips.length, 4)
})
test('cut preview reflects unsaved camera decisions, with a silent angle falling back to the first mic', () => {
  const result = listen(
    -1,
    [3, 2, 4, 1].map((camera, i) => ({ camera, frame: 10 + i * 60 })),
  )
  assert.deepEqual(
    audio(result).map((x) => [x.asset, x.start, x.len]),
    [
      ['c', 10, 60],
      ['b', 70, 60],
      ['a', 130, 60],
      ['a', 190, 60],
    ],
  )
  assert.equal(audio(result)[1].offset, 40)
  assert.ok(samePictures(grid, result))
  assert.equal(listen(1), grid)
})
