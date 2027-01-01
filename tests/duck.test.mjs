import test from 'node:test'
import assert from 'node:assert/strict'
import { controlTracks, duckEnvelope } from '../src/duck.ts'
import { analysisRequest } from '../src/analyze.ts'
import { blank, clip } from '../src/model.ts'
import { plan, schemas } from '../src/commands.ts'
const request = { type: 'duck', lane: 'V1', gapFrames: 6, fadeFrames: 2, reductionDb: 14 }
test('ducking joins breaths and preserves the timestamp of an offset music clip', () => {
  const power = new Float32Array(100)
  for (const i of [10, 11, 17, 18, 39, 40]) power[i] = 0.01
  const { ranges, points } = duckEnvelope(power, 200, request)
  assert.deepEqual(ranges, [
    { a: 210, b: 219 },
    { a: 239, b: 241 },
  ])
  assert.deepEqual(
    points.map((k) => [k.frame, k.db]),
    [
      [208, 0],
      [210, -14],
      [219, -14],
      [221, 0],
      [237, 0],
      [239, -14],
      [241, -14],
      [243, 0],
    ],
  )
  assert.throws(() => duckEnvelope(power, 200, { ...request, thresholdDb: -12 }), /기준/)
  assert.throws(() => duckEnvelope(power, 200, { ...request, fadeFrames: 0 }), /설정/)
})
test('clip boundaries, eligibility, local commands and the MCP schema agree', () => {
  const v = { id: 'v', kind: 'video', frames: 300, hasSound: true },
    a = { ...v, id: 'a', kind: 'audio' }
  const target = { ...clip(a, 30), len: 60, offset: 40 }
  const p = { ...blank(), assets: [v, a], clips: [clip(v, 0), target] }
  const { points } = duckEnvelope(new Float32Array(60).fill(0.15), 30, request)
  assert.deepEqual(points, [
    { frame: 30, db: -14 },
    { frame: 89, db: -14 },
  ])
  assert.deepEqual(controlTracks(p, target), ['V1'])
  assert.deepEqual(controlTracks({ ...p, muted: { V1: true } }, target), [])
  assert.deepEqual(controlTracks({ ...p, locks: { V1: true } }, target), ['V1'])
  assert.equal(
    plan(p, [{ type: 'volume', id: target.id, points, replace: true }]).project.clips[1].volume[0].frame,
    40,
  )
  assert.equal(analysisRequest('V1 기준 덕킹 -9dB').reductionDb, 9)
  assert.equal(analysisRequest('V1 덕킹 하지 마'), undefined)
  assert.equal(
    schemas.editor_analyze.safeParse({ projectId: p.id, revision: 1, clipId: target.id, analysis: request })
      .success,
    true,
  )
})
