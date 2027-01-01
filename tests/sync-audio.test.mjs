import assert from 'node:assert/strict'
import test from 'node:test'
import { correlate } from '../src/sync-audio.ts'
import { analysisRequest } from '../src/analyze.ts'
const value = (x) =>
  x < 0 ? 0 : Math.pow(Math.sin(0.2 * x) * Math.cos(x * x * 0.000023), 4) + 0.3 * Math.cos(x * 0.0123)
test('audio estimates recover both signs, unequal ranges, nonzero anchors and gain', () => {
  for (const [shift, base] of [
    [-17, 0],
    [211, 180],
    [-77, -120],
    [0, 0],
  ]) {
    const a = Float32Array.from({ length: 1200 }, (_, i) => value(i + 420))
    const b = Float32Array.from(
      { length: 1390 },
      (_, i) => value(i + 420 + (base - shift) * 4) * 0.37 + 0.1 + 0.02 * Math.sin(i),
    )
    const m = correlate(a, b, base, 0)
    assert.equal(m.delta, shift)
    assert.ok(m.score > 0.96)
  }
  assert.deepEqual(analysisRequest('2번 카메라 자동 싱크'), { type: 'cameraSync', camera: 2 })
})
test('no offset for silence, short clips, or equally strong periodic matches', () => {
  const tone = Float32Array.from(
    { length: 1200 },
    (_, i) => Math.max(0, Math.sin((i / 120) * Math.PI * 2)) ** 2,
  )
  const quiet = new Float32Array(1200)
  assert.throws(() => correlate(tone, tone, 0, 0), /반복/)
  assert.throws(() => correlate(quiet, quiet, 0, 0), /소리/)
  assert.throws(() => correlate(tone.slice(0, 90), tone, 0, 0), /2초/)
})
