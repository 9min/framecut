import test from 'node:test'
import assert from 'node:assert/strict'
import { measureScope, chroma, paintScope } from '../src/scopes.ts'
import { scopeModes } from '../src/scope-types.ts'
const row = new Uint8ClampedArray([
  0, 0, 0, 255, 255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255,
])
const sum = (arr) => arr.reduce((a, b) => a + b, 0)
test('full-range luma, image position and RGB histogram agree for test bars', () => {
  for (const mode of scopeModes) {
    const { stats, counts, width } = measureScope(mode, row, 5)
    assert.deepEqual(stats, { min: 0, max: 255, mean: 102, black: 1, white: 1, samples: 5 })
    assert.equal(sum(counts), mode === 'parade' || mode === 'histogram' ? 15 : 5)
    const pixels = paintScope(mode, counts, width)
    assert.equal(pixels.length, width * 256 * 4)
    assert.ok(pixels.some((x) => x > 0))
    if (mode === 'waveform') {
      for (const [i, value] of [0, 54, 182, 18, 255].entries())
        assert.equal(counts[width * (255 - value) + Math.floor((i * width) / 5)], 1)
    }
    if (mode === 'histogram') {
      for (const channel of [0, 256, 512]) {
        assert.equal(counts[channel], 3)
        assert.equal(counts[channel + 255], 2)
      }
    }
    if (mode === 'parade') {
      for (const [i, x] of [0, 128, 256].entries())
        assert.equal(counts[x + Math.floor((128 * (i + 1)) / 5)], 1)
    }
    if (mode === 'vectorscope') {
      assert.equal(counts[128 * 256 + 128], 2)
      assert.equal(chroma(255, 0, 0)[1], 34)
      assert.equal(chroma(0, 0, 255)[0], 222)
      assert.equal(chroma(0, 255, 255)[1], 222)
      assert.equal(chroma(255, 255, 0)[0], 34)
    }
  }
  assert.throws(() => measureScope('parade', row, 4))
})
test('a fully white portrait frame has no dark pixels, alpha is ignored', () => {
  const arr = new Uint8ClampedArray(120 * 240 * 4).fill(255)
  const { stats } = measureScope('vectorscope', arr, 120)
  assert.equal(stats.white, 28800)
  assert.equal(stats.mean, 255)
  assert.equal(stats.black, 0)
  assert.equal(measureScope('waveform', new Uint8ClampedArray([0, 0, 0, 0]), 1).stats.black, 1)
})
