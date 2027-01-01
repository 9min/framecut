import test from 'node:test'
import assert from 'node:assert/strict'
import { snapOffset } from '../src/snap.ts'

test('snapping finds the closest edge or moving playhead inside the original radius', () => {
  assert.deepEqual(snapOffset([0, 70, 100], [25, 55], 14, 3, 5), { frame: 70, delta: 15 })
  assert.deepEqual(snapOffset([0, 70, 100], [25, 55], 14, 39, 5), { frame: 39, delta: 14 })
  assert.equal(snapOffset([0, 70, 100], [25], 40, 50, 5), undefined)
  assert.deepEqual(snapOffset([], [30], -29, 0, 2), { frame: 0, delta: -30 })
})
test('closest distance agrees with exhaustive search across 10,000 snap positions', () => {
  const marks = Array.from({ length: 10000 }, (_, i) => Math.floor(i * 17.75))
  const edges = [125, 218]
  for (let i = 0; i < 60; i++) {
    const head = i * 3000,
      delta = i * 2971 - 130,
      r = 1 + (i % 10)
    let min = r
    for (const x of [...marks, head]) for (const e of edges) min = Math.min(min, Math.abs(x - e - delta))
    const hit = snapOffset(marks, edges, delta, head, r)
    if (min === r) assert.equal(hit, undefined)
    else {
      assert.equal(Math.abs(hit.delta - delta), min)
      assert.ok(edges.includes(hit.frame - hit.delta))
    }
  }
})
