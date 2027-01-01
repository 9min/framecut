import test from 'node:test'
import assert from 'node:assert/strict'
import { controlTracks, duckEnvelope } from '../src/duck.ts'
import { analyze, analysisRequest } from '../src/analyze.ts'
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

test('dialogue cues trigger a clipped envelope without decoding media or reading hidden footage', async () => {
  const audio = { id: 'a', kind: 'audio', frames: 600, hasSound: true }
  const target = { ...clip(audio, 30), len: 180, offset: 75 }
  const cue = (start, len, props) => ({ ...clip(undefined, start), len, ...props })
  const p = {
    ...blank(),
    muted: { T1: true },
    assets: [audio],
    clips: [
      target,
      cue(200, 60),
      cue(0, 17),
      cue(136, 8, { disabled: true }),
      cue(52, 14),
      cue(17, 21),
      cue(41, 6),
      cue(114, 6, { text: '   ' }),
      cue(260, 60),
    ],
  }
  const request = analysisRequest('T1 기준 덕킹 -9dB')
  assert.deepEqual(request, { type: 'duck', lane: 'T1', reductionDb: 9 })
  assert.deepEqual(controlTracks(p, target), ['T1'])
  const signal = new AbortController()
  const check = (overrides = {}) => analyze(p, target.id, {}, { ...request, ...overrides }, signal.signal)
  const { duck, ops } = await check()
  assert.deepEqual(duck.ranges, [
    { a: 30, b: 66 },
    { a: 200, b: 210 },
  ])
  assert.deepEqual(
    duck.points.map((q) => [q.frame, q.db]),
    [
      [30, -9],
      [66, -9],
      [72, 0],
      [194, 0],
      [200, -9],
      [209, -9],
    ],
  )
  assert.equal(plan(p, ops).project.clips[0].volume.at(-1).frame, 254)
  assert.equal(
    schemas.editor_analyze.safeParse({ projectId: p.id, revision: 1, clipId: target.id, analysis: request })
      .success,
    true,
  )
  assert.throws(() => check({ lane: 'T2' }), /자막/)
  assert.throws(() => check({ thresholdDb: -12 }), /음량/)
  assert.throws(() => check({ reductionDb: 55 }), /설정/)
  target.muted = true
  assert.throws(() => check(), /음소거/)
  target.muted = false
  signal.abort()
  assert.throws(() => check(), /abort/i)
})
