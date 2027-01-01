import assert from 'node:assert/strict'
import test from 'node:test'
import { fillLevels } from '../src/audio-levels.ts'
import { fadeLevel, fadeShapes } from '../src/fades.ts'
import { SPF } from '../src/primitives.ts'

const points = [-12, -3, 0, 12, -60, 1, -2, 0, 0].map((db, i) => ({ frame: i * 2 - 3, db }))
test('automation matches the direct formula across integer keys, partial and nested blocks', () => {
  let worst = 0
  for (const curve of fadeShapes) {
    // Evaluate the dB reference near zero to avoid losing fractional sample
    // precision when adding a tiny fraction to a 24-hour timestamp.
    const ref = { volume: points }
    let original
    for (const base of [0, 2589000]) {
      const c = {
        volume: points.map((k) => ({ ...k, frame: base + k.frame })),
        fadeIn: { a: base - 2, b: base + 9, curve },
        fadeOut: { a: base + 6, b: base + 14, curve },
      }
      const first = base - 4
      const n = 20 * SPF + 41
      const parent = Float64Array.from({ length: n }, (_, i) => 0.75 + 0.25 * Math.cos(i / 2000))
      const block = new Float64Array(n + 20).fill(-1)
      fillLevels(block, c, first, n, parent)
      const ramps = { ...c, volume: undefined }
      for (let i = 0; i < n; i++) {
        const expected = fadeLevel(ramps, first + i / SPF) * fadeLevel(ref, -4 + i / SPF) * parent[i]
        worst = Math.max(worst, Math.abs(block[i] - expected))
      }
      const dbOnly = new Float64Array(n)
      fillLevels(dbOnly, { volume: c.volume }, first, n, parent)
      if (original) assert.deepEqual(dbOnly, original)
      original = dbOnly
      assert.equal(block[n], -1)
      const section = new Float64Array(2 * SPF + 20)
      fillLevels(section, c, first + 7, section.length, parent.subarray(7 * SPF))
      assert.deepEqual(section, block.slice(7 * SPF, 7 * SPF + section.length))
    }
  }
  assert.ok(worst < 1e-11, String(worst))
})
test('only two key searches per frame or less even with 2400 volume keys', () => {
  let lookups = 0
  const volume = Array.from({ length: 2400 }, (_, i) => ({
    get frame() {
      lookups++
      return i
    },
    db: i % 2 ? 12 : -60,
  }))
  const out = new Float64Array(6 * SPF)
  fillLevels(out, { volume }, 1201, out.length)
  assert.ok(lookups < 160, String(lookups))
  assert.equal(out[0], 10 ** (12 / 20))
  assert.equal(out[SPF], 0.001)
  fillLevels(out, {}, 0, out.length)
  assert.ok(out.every((x) => x === 1))
})
