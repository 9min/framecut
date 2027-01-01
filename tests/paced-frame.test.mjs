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

test('60 fps pre-roll includes the first picture when audio jumps across it between refreshes', () => {
  assert.equal(pacedFrame(19.26, 19, undefined, 44, 60), 19)
  assert.equal(pacedFrame(19.9, 19, undefined, 44, 60), 20)
  assert.equal(pacedFrame(21.18, 20, 16.7, 44, 60), 21)
  assert.equal(pacedFrame(19.9, 19, undefined, 44, 30), 19)
  assert.equal(pacedFrame(19.9, 19, undefined, 20, 60), 19)
  assert.equal(pacedFrame(21.18, 19, undefined, 44, 60), 21)
})

test('60 fps corrects alternating late and early reads for one refresh only', () => {
  assert.equal(pacedFrame(23.74, 23, 16.7, 200, 60, 0.64), 24)
  assert.equal(pacedFrame(25.02, 24, 16.7, 200, 60, 1.28), 25)
  assert.equal(pacedFrame(51.26, 49, 16.7, 200, 60, 1.28), 50)
  assert.equal(pacedFrame(76.22, 74, 16.7, 200, 60, 1.6), 75)
  assert.equal(pacedFrame(51.26, 49, 16.7, 200, 60, 1), 51)
  assert.equal(pacedFrame(23.74, 23, 16.7, 200, 60, 0), 23)
  assert.equal(pacedFrame(23.6, 23, 16.7, 200, 60, 0.64), 23)
  assert.equal(pacedFrame(51.26, 49, 33.3, 200, 60, 1.28), 51)
})

test('60 fps keeps a ready picture on a late audio read but catches up after a stall', () => {
  assert.equal(pacedFrame(57.02, 55, 16.7, 200, 60), 56)
  assert.equal(pacedFrame(57.66, 56, 16.7, 200, 60), 57)
  assert.equal(pacedFrame(57.02, 55, 33.3, 200, 60), 57)
  assert.equal(pacedFrame(57.02, 55, 8.3, 200, 60), 57)
  assert.equal(pacedFrame(57.25, 55, 16.7, 200, 60), 57)
  assert.equal(pacedFrame(58.38, 55, 16.7, 200, 60), 58)
  assert.equal(pacedFrame(57.02, 55, 16.7, 57, 60), 57)
  assert.equal(pacedFrame(57.02, 55, 33.3, 200), 57)
})

test('60 fps preview accounts for every picture across 11 refresh rates, 16 clock phases and a quantized 48 kHz device', () => {
  const period = 1000 / 60
  for (const hz of [60, 72, 75, 80, 90, 100, 110, 120, 144, 165, 240]) {
    for (let phase = 0; phase < 16; phase++) {
      let last = -1,
        previous = 0,
        previousAt = 0
      const times = []
      for (let tick = 0; tick < hz * 60 + 1; tick++) {
        const ms = ((tick + phase / 16) * 1000) / hz
        const at = (Math.floor((ms * 48) / 128) * 128) / 48 / period
        const f = pacedFrame(at, last, last < 0 ? undefined : ms - previous, 3600, 60, at - previousAt)
        if (f <= last || f >= 3600) continue
        assert.equal(f, last + 1)
        assert.ok(f - at <= 0.25 && at - f < 0.98)
        times.push(tick)
        previous = ms
        previousAt = at
        last = f
      }
      assert.equal(times.length, 3600)
      if (!phase && hz % 60 === 0) assert.ok(times.every((t, i) => t === (i * hz) / 60))
      if (hz === 90) assert.ok(times.every((t, i) => !i || t - times[i - 1] <= 2))
    }
  }
})
