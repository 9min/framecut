import assert from 'node:assert/strict'
import test from 'node:test'
import { LoudnessMeter, loudnessGain } from '../src/loudness.ts'
import { SR, SPF, blank } from '../src/model.ts'
const sample = (seconds, hz, amplitude, phase = 0) =>
  Float32Array.from(
    { length: SR * seconds * 2 },
    (_, i) => amplitude * Math.sin((2 * Math.PI * hz * Math.floor(i / 2)) / SR + phase),
  )
function measure(data, split = false) {
  const m = new LoudnessMeter()
  if (!split) m.push(data)
  else for (let i = 0; i < data.length; i += 1118) m.push(data.subarray(i, i + 1118))
  const a = 7
  return m.finish({ a, b: a + Math.floor(data.length / (2 * SPF)) })
}
test('integrated loudness includes only complete overlapping blocks with absolute and relative gates', () => {
  const t = sample(1, 1000, 0.125)
  const a = measure(t)
  assert.ok(Math.abs(a.integrated + 18.055) < 0.01)
  assert.ok(Math.abs(a.truePeak + 18.06) < 0.02)
  assert.equal(a.blocks, 7)
  assert.deepEqual(measure(t, true), a)
  const rest = sample(2, 1000, 0.0005)
  const data = new Float32Array(t.length + rest.length)
  data.set(t)
  data.set(rest, t.length)
  const b = measure(data)
  assert.equal(b.blocks, 27)
  assert.equal(b.gated, 10)
  assert.ok(b.integrated > a.integrated - 1)
  const quiet = measure(sample(1, 1000, 0.0001))
  assert.equal(quiet.integrated, null)
  assert.ok(quiet.truePeak < -70)
  const short = measure(sample(0.3, 1000, 0.1))
  assert.equal(short.integrated, null)
  assert.equal(short.blocks, 0)
  assert.equal(measure(new Float32Array(48000)).truePeak, null)
})
test('4x interpolation finds intersample overshoots, flushes tails and reports absolute peak frames', () => {
  const tone = sample(1, 12000, 0.95, Math.PI / 4)
  const r = measure(tone, true)
  assert.ok(r.truePeak > r.samplePeak + 2.8)
  assert.ok(Math.abs(r.truePeak - 20 * Math.log10(0.95)) < 0.15)
  const data = new Float32Array(SR * 2)
  data.set(tone.subarray(0, 20), data.length - 20)
  const tail = measure(data)
  assert.ok(tail.truePeak > tail.samplePeak + 2)
  assert.equal(tail.peakFrame, 36)
  assert.ok(tail.frames.every((f) => f >= 7 && f < 37))
  assert.equal(tail.history.length, tail.frames.length)
})
test('absolute master gain proposals respect current gain, peak ceiling, limits and silence', () => {
  const r = measure(sample(1, 1000, 0.125))
  const p = { ...blank(), mixer: { master: { gain: -6 } } }
  const loud = loudnessGain(p, r, -5, -8.17)
  assert.ok(loud.peak <= -8.17 && loud.peak > -8.28)
  assert.equal(loud.limited, true)
  assert.equal(loud.gain, 3.8)
  const quiet = loudnessGain(p, r, -24, -1)
  assert.equal(quiet.limited, false)
  assert.ok(Math.abs(quiet.expected + 24) <= 0.05)
  assert.equal(loudnessGain(p, { ...r, integrated: null }, -14, -1), undefined)
  assert.equal(loudnessGain(p, { ...r, truePeak: 64 }, -14, -1).unsafe, true)
  assert.throws(() => loudnessGain(p, r, 0, -1))
  assert.throws(() => loudnessGain(p, r, -16, 1))
})
