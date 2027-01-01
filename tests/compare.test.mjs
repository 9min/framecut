import assert from 'node:assert/strict'
import test from 'node:test'
import { compare } from '../scripts/compare.mjs'
const sample = () => ({
  cpu: 'test',
  type: '2×1080p30 · 60s',
  ram: 1000,
  platform: 'os',
  chrome: 'test',
  mode: 'headless',
  results: [48, 50, 52].map((p95) => ({
    drawn: 1800,
    missed: 0,
    maxGap: 55,
    underruns: 0,
    starved: 0,
    jsHeap: 2 ** 26,
    seek: { n: 50, p95, p99: 74 },
  })),
})
test('do not compare different devices or incomplete frame counts', () => {
  const a = sample(),
    b = sample()
  assert.deepEqual(compare(a, { ...b, chrome: 'other' }).mismatches, ['chrome'])
  assert.throws(() => compare(a, { ...b, results: b.results.slice(0, 2) }), /3회/)
  b.results[0].drawn--
  assert.throws(() => compare(a, b), /1,800/)
})
test('repeat signal uses medians, counts and percentage points', () => {
  const a = sample(),
    b = sample()
  assert.deepEqual(compare(a, b).review, [])
  for (const r of b.results) {
    r.seek.p95 *= 1.1
    r.missed = 4
    r.drawn -= 4
    r.jsHeap *= 1.1
  }
  b.results[0].underruns++
  b.results[1].starved++
  assert.deepEqual(compare(a, b).review, ['seek95', 'heap', 'missed', 'late', 'starved'])
  const low = sample()
  low.results[0].missed = 1
  low.results[0].drawn--
  assert.deepEqual(compare(a, low).review, [])
})
test('a paired comparison checks each 100-selection sample and reports the median increase', () => {
  const a = sample(),
    b = sample()
  for (const r of a.results) r.selection = { count: 100, p95: 20 }
  b.results[0].selection = { count: 100, p95: 22 }
  assert.throws(() => compare(a, b), /100회/)
  b.results[1].selection = { count: 100, p95: 19 }
  b.results[2].selection = { count: 100, p95: 23 }
  assert.deepEqual(compare(a, b).review, ['selection'])
  const historical = compare(sample(), b).rows.find((r) => r.key === 'selection')
  assert.equal(historical.before, null)
  assert.equal(historical.change, null)
  b.results[2].selection.count = 99
  assert.throws(() => compare(a, b), /100회/)
})
test('one trial over budget is visible even when the median is faster', () => {
  const a = sample(),
    b = sample()
  b.results[1].seek.p95 = 121
  b.results[2].missed = 10
  b.results[2].drawn -= 10
  for (const r of b.results) delete r.jsHeap
  const diff = compare(a, b)
  assert.deepEqual(diff.review, ['seek95', 'missed'])
  assert.equal(diff.rows.find((r) => r.key === 'heap').after, null)
  assert.equal(diff.rows.find((r) => r.key === 'missed').overBudget, true)
})
