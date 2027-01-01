import assert from 'node:assert/strict'
import test from 'node:test'
import { FPS, SPF } from '../src/primitives.ts'
import { trimPreroll } from '../src/primed-audio.ts'
const samples = Float32Array.from({ length: 6 * 2 * SPF }, (_, i) => i)
test('move a primed stereo packet to a later frame without copying or changing its end', () => {
  for (const start of [0, 4, 126, 253, 45000, 2591994]) {
    const packet = { samples, timestamp: start / FPS }
    for (const frames of [1, 2, 3]) {
      const result = trimPreroll(packet, start + frames)
      assert.equal(result.timestamp, (start + frames) / FPS)
      assert.equal(result.samples.buffer, samples.buffer)
      assert.equal(result.samples.length, 2 * SPF * (6 - frames))
      assert.equal(result.samples[0], 2 * SPF * frames)
      assert.equal(result.samples.at(-1), samples.at(-1))
    }
    assert.equal(packet.samples.length, 6 * 2 * SPF)
    assert.equal(packet.timestamp, start / FPS)
  }
})
test('seek, repeat, partial tail and late moves require a new preparation', () => {
  const packet = { samples, timestamp: 45 / FPS }
  for (const frame of [NaN, 44, 45, 45.5, 49, 51]) assert.equal(trimPreroll(packet, frame), undefined)
  assert.equal(trimPreroll({ ...packet, cycle: 6 }, 46), undefined)
  assert.equal(trimPreroll({ ...packet, samples: samples.subarray(0, 3 * SPF * 2) }, 46), undefined)
})
