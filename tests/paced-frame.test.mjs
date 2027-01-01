import assert from 'node:assert/strict'
import test from 'node:test'
import { pacedFrame } from '../src/paced-frame.ts'
import { FPS } from '../src/primitives.ts'
const period = 1000 / FPS
test('display cadence only settles a tie within a quarter frame of the next picture', () => {
  assert.equal(pacedFrame(1.01, 0, period / 2, 10), 0)
  assert.equal(pacedFrame(0.99, 0, period, 10), 1)
  assert.equal(pacedFrame(0.75, 0, period, 10), 0)
  assert.equal(pacedFrame(1.25, 0, period / 2, 10), 1)
  assert.equal(pacedFrame(1.02, 0, 0, 10), 1)
  assert.equal(pacedFrame(24.95, 3, period * 21, 40), 24)
  assert.equal(pacedFrame(9.98, 9, period, 10), 9)
  assert.equal(pacedFrame(10, 9, period / 2, 10), 10)
})
test('clock quantization does not create a 3:1 cadence or accumulate drift', () => {
  for (const hz of [60, 90, 120, 144]) {
    const times = []
    let last = -1,
      previous = 0
    for (let tick = 0; tick < hz * 60; tick++) {
      const ms = (tick * 1000) / hz
      const audio = (Math.floor((ms * 48) / 128) * 128) / 48 / period
      const f = pacedFrame(audio, last, ms - previous, 1800)
      if (f <= last) continue
      assert.equal(f, last + 1)
      assert.ok(f - audio <= 0.25 && audio - f < 0.98)
      times.push(tick)
      last = f
      previous = ms
    }
    assert.equal(times.length, 1800)
    if (hz % 30 === 0) assert.ok(times.every((t, i) => t === (i * hz) / 30))
  }
})
