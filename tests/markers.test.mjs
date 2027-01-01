import test from 'node:test'
import assert from 'node:assert/strict'
import { markerIndex, adjacentMarker, markerGroups } from '../src/markers.ts'
import { snapOffset } from '../src/snap.ts'

test('marker search normalizes old archives without rewriting marker data', () => {
  const marks = [40, 3, 3, -1, 100, 9, NaN, 90, 0.5]
  const copy = marks.slice()
  const points = markerIndex(marks)
  assert.deepEqual(points, [3, 9, 40, 90, 100])
  assert.equal(markerIndex(marks), points)
  assert.equal(adjacentMarker(marks, 10, 80, true), 9)
  assert.equal(adjacentMarker(marks, 100, 80, true), 40)
  assert.equal(adjacentMarker(marks, 40, 80, false), undefined)
  assert.equal(adjacentMarker(marks, 9, 40, false), 40)
  assert.deepEqual(marks, copy)
})
test('dense groups cover every marker in view with stable counts while scrolling', () => {
  const points = Array.from({ length: 180000 }, (_, i) => i * 3)
  assert.equal(markerIndex(points), points)
  for (const scale of [0.0011, 0.004, 1 / 3, 1.12, 3, 6, 7, 9]) {
    const overview = markerGroups(points, scale, 0, points.at(-1) * scale)
    assert.equal(
      overview.reduce((s, g) => s + g.count, 0),
      points.length,
    )
    for (const start of [0, 84, 144, 375, 711]) {
      const groups = markerGroups(points, scale, start, start + 1440)
      assert.ok(groups.length <= 106)
      assert.deepEqual(
        groups,
        overview.filter(
          (g) => g.frame * scale <= start + 1440 && g.frame * scale >= Math.floor(start / 14) * 14 - 1e-7,
        ),
      )
      for (const g of groups) assert.equal(g.last, g.frame + (g.count - 1) * 3)
    }
  }
  const small = [3, 4, 5]
  assert.equal(markerGroups(small, 0.01, 0, 100).length, small.length)
})
test('at nine pixels per frame the magnet still catches a six-pixel miss', () => {
  assert.deepEqual(snapOffset([0], [0, 64], 16 + 6 / 9, 0, 8 / 9, [16]), { frame: 16, delta: 16 })
  assert.equal(snapOffset([0], [0, 64], 17, 0, 8 / 9, [16]), undefined)
})
test('separate marker and edge lookups preserve all original tie breaks', () => {
  const sorted = [0, 40, 98, 150, 230, 235]
  const marks = [1, 39, 48, 88, 119, 230, 290]
  const combined = sorted.concat(marks).sort((a, b) => a - b)
  for (let delta = -90; delta < 300; delta++) {
    const edges = [23, 44]
    assert.deepEqual(
      snapOffset(sorted, edges, delta, 165, 42, marks),
      snapOffset(combined, edges, delta, 165, 42),
    )
  }
})
