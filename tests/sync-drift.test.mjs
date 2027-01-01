import test from 'node:test'
import assert from 'node:assert/strict'
import { fitCamera, syncRegions } from '../src/sync-drift.ts'
import { analysisRequest } from '../src/analyze.ts'
import { schemas } from '../src/commands.ts'
import { cameraFrame } from '../src/camera-time.ts'

const bounds = { a: 1800, b: 109800 }
const at = (delta, frame) => ({ frame, delta, overlap: 300, score: 0.92, separation: 0.21 })
const points = [at(-3, 1949), at(6, 55799), at(15, 109649)]
const camera = { id: 'second', delta: 0 }
test('recording windows stay bounded, including the shortest supported take', () => {
  assert.deepEqual(syncRegions({ a: 5, b: 185 }), [
    { a: 5, b: 65 },
    { a: 65, b: 125 },
    { a: 125, b: 185 },
  ])
  assert.throws(() => syncRegions({ a: 5, b: 184 }), /6초/)
  assert.deepEqual(syncRegions(bounds), [
    { a: 1800, b: 2100 },
    { a: 55650, b: 55950 },
    { a: 109500, b: 109800 },
  ])
  const result = fitCamera(camera, bounds, points)
  assert.equal(result.calibration.start, -3)
  assert.equal(result.calibration.end, 15)
  assert.equal(cameraFrame(result.calibration.angle, 55799), 55805)
  assert.equal(result.overlap, 900)
  assert.deepEqual(analysisRequest('2번 카메라 두 지점 자동 싱크'), {
    type: 'cameraSync',
    camera: 2,
    drift: true,
  })
  assert.deepEqual(analysisRequest('3번 드리프트 보정'), { type: 'cameraSync', camera: 3, drift: true })
  const call = { projectId: 'p', revision: 1, clipId: 'c', analysis: analysisRequest('3번 드리프트 보정') }
  assert.deepEqual(schemas.editor_analyze.parse(call), call)
  assert.equal(
    schemas.editor_analyze.safeParse({ ...call, analysis: { ...call.analysis, camera: 1 } }).success,
    false,
  )
})
test('a discontinuity or unreliable audio must not produce a global calibration', () => {
  for (const middle of [
    at(3, 55799),
    at(10, 55799),
    { ...points[1], score: 0.29 },
    { ...points[1], separation: 0.02 },
    { ...points[1], overlap: 26 },
  ])
    assert.throws(() => fitCamera(camera, bounds, [points[0], middle, points[2]]), /중간 지점|공통 소리/)
  const aligned = fitCamera(
    camera,
    bounds,
    points.map((x) => ({ ...x, delta: 4 })),
  )
  assert.deepEqual(aligned.calibration.angle, { id: 'second', delta: 4 })
})
