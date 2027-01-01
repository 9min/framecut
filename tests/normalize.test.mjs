import test from 'node:test'
import assert from 'node:assert/strict'
import { samplePeak, reading, peakPlan, summary } from '../src/normalize.ts'
import { analysisRequest } from '../src/analyze.ts'
import { schemas } from '../src/commands.ts'
const rows = [
  { id: 'a', gain: 0, db: -6 },
  { id: 'b', gain: -3, db: -12 },
]
test('stereo peak uses both channels, honors current gain and excludes digital silence', () => {
  const max = samplePeak(0.25, new Float32Array([0.01, -0.5, 0.2, 0]))
  assert.equal(max, 0.5)
  const a = reading({ id: 's', gain: -4 }, max)
  assert.ok(Math.abs(a.db + 10.0206) < 0.001)
  assert.equal(peakPlan([a], -1)[0].next, 5.021)
  const silent = peakPlan([reading({ id: 'z', gain: 1 }, 0)], -1)[0]
  assert.equal(silent.next, 1)
  assert.match(summary(silent), /무음/)
  assert.throws(() => samplePeak(0, new Float32Array([NaN])), /손상/)
})
test('peak normalization independently or as a group, hard gain limits remain visible', () => {
  assert.deepEqual(
    peakPlan(rows, -1).map((x) => x.next),
    [5, 8],
  )
  assert.deepEqual(
    peakPlan(rows, -1, true).map((x) => x.next),
    [5, 2],
  )
  const low = [rows[0], { ...rows[1], db: -58, gain: 11 }]
  assert.deepEqual(
    peakPlan(low, -1, true).map((x) => x.next),
    [1, 12],
  )
  assert.ok(peakPlan(low, -1, true).every((x) => x.clipped))
  assert.equal(peakPlan(low, -1)[1].next, 12)
  assert.throws(() => peakPlan(rows, 1), /범위/)
})
test('text and MCP peak targets are explicit and negative requests do not schedule an edit', () => {
  assert.equal(analysisRequest('피크 정규화 −3.5 dBFS').targetDb, -3.5)
  assert.equal(analysisRequest('음량 정규화').targetDb, -1)
  assert.equal(analysisRequest('피크 정규화 하지 마'), undefined)
  assert.equal(analysisRequest('피크 정규화\n장면 찾아'), undefined)
  assert.equal(
    schemas.editor_analyze.safeParse({
      projectId: 'p',
      revision: 1,
      clipId: 'a',
      analysis: { type: 'normalize', targetDb: 1 },
    }).success,
    false,
  )
})
