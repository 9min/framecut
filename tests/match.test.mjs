import test from 'node:test'
import assert from 'node:assert/strict'
import { clip, blank, edit, validate } from '../src/model.ts'
import { matchSource, sourceUses } from '../src/match.ts'
const a = { id: 'a', name: 'A', kind: 'video', frames: 300, hasSound: true }
const b = { ...a, id: 'b', name: 'B' }
const v = clip(a, 0),
  top = clip(b, 0, 'V2'),
  p = { ...blank(), assets: [a, b], clips: [v] }
test('source match follows visible order including locked tracks, explicit overlapping selection wins', () => {
  const q = validate({ ...p, clips: [v, top], locks: { V2: true } })
  assert.equal(matchSource(q, 5).asset, b)
  assert.equal(matchSource(q, 5, v.id).asset, a)
  assert.equal(matchSource({ ...q, muted: { V2: true } }, 12).asset, a)
  assert.equal(matchSource(q, 300).match.sourceFrame, 299)
  assert.throws(() => matchSource(q, 301))
  assert.throws(() => matchSource(q, 6, undefined, 'invalid'))
  assert.throws(() => matchSource({ ...q, clips: [{ ...v, start: 32 }] }, 15))
})
test('matched source accounts for split offsets, visual takes and frozen pictures', () => {
  const trimmed = edit(p, { type: 'ripple', a: 30, b: 60 })
  assert.equal(matchSource(trimmed, 30).match.sourceFrame, 60)
  const take = edit(p, { type: 'take', id: v.id, a: 90, b: 160, offset: 42, asset: b.id })
  assert.equal(matchSource(take, 98).asset, b)
  assert.equal(matchSource(take, 98).match.sourceFrame, 50)
  assert.equal(matchSource(take, 160).match.sourceFrame, 160)
  const hold = edit(p, { type: 'hold', id: v.id, frame: 85, frames: 50 })
  assert.equal(matchSource(hold, 134).match.sourceFrame, 85)
  assert.equal(matchSource(hold, 145).match.sourceFrame, 95)
})
test('match maps every frame of a reverse clip and linear speed ramp', () => {
  const rev = edit(p, { type: 'speed', id: v.id, from: 200, reverse: true })
  for (let i = 0; i < 150; i++) assert.equal(matchSource(rev, i).match.sourceFrame, 299 - i * 2)
  const ramp = edit(p, { type: 'speed', id: v.id, from: 50, to: 150 })
  for (let i = 0; i < 300; i++)
    assert.equal(matchSource(ramp, i).match.sourceFrame, Math.floor(i / 2 + (i * i) / 600 + 0.0003))
})

test('binary lookup equals every frame of a ramp, hold, split, take and reverse, including skipped frames', () => {
  for (const q of [
    edit(p, { type: 'speed', id: v.id, from: 200, reverse: true }),
    edit(p, { type: 'speed', id: v.id, from: 25, to: 150, reverse: true }),
    edit(p, { type: 'speed', id: v.id, from: 25, to: 250 }),
    edit(p, { type: 'hold', id: v.id, frame: 85, frames: 50 }),
    edit(p, { type: 'split', id: v.id, frame: 70 }),
    edit(p, { type: 'take', id: v.id, a: 90, b: 160, offset: 42, asset: b.id }),
  ]) {
    const table = new Map()
    for (const c of q.clips)
      for (let i = c.start; i < c.start + c.len; i++) {
        const { match } = matchSource(q, i, c.id)
        const k = match.asset + '_' + match.sourceFrame
        table.set(k, [...(table.get(k) ?? []), i])
      }
    for (const id of ['a', 'b'])
      for (let n = 0; n < 300; n++) {
        const points = sourceUses(q, id, n)
          .flatMap((u) => Array.from({ length: u.b - u.a }, (_, i) => u.a + i))
          .sort((x, y) => x - y)
        assert.deepEqual(
          points,
          (table.get(id + '_' + n) ?? []).sort((x, y) => x - y),
        )
      }
  }
})
test('reused source returns every occurrence in timeline order', () => {
  const q = { ...p, clips: [clip(a, 350), v, clip(a, 0, 'V2')], muted: { V2: true } }
  const hits = sourceUses(q, a.id, 4)
  assert.deepEqual(
    hits.map((h) => [h.lane, h.a, h.disabled]),
    [
      ['V2', 4, true],
      ['V1', 4, false],
      ['V1', 354, false],
    ],
  )
  assert.throws(() => sourceUses(q, a.id, 300))
  assert.throws(() => sourceUses(q, 'unknown', 0))
})

test('nested trims, a hold, multiple placements and empty tails stay in the parent clock', () => {
  const hold = edit(p, { type: 'hold', id: v.id, frame: 55, frames: 30 })
  const q = edit(hold, { type: 'nest', ids: hold.clips.map((x) => x.id), name: '속도' })
  const inside = q.clips[0]
  const r = edit(q, { type: 'change', id: inside.id, patch: { start: 101, len: 13, offset: 60 } })
  const z = edit(r, { type: 'nest', ids: [inside.id], name: '개요' })
  const both = edit(z, { type: 'placeSequence', sequence: z.clips[0].sequence, lane: 'V1', frame: 220 })
  const hit = matchSource(both, 111)
  assert.equal(hit.match.sourceFrame, 55)
  assert.deepEqual(hit.match.path, ['개요', '속도'])
  assert.equal(hit.match.clipId, both.clips[0].id)
  assert.deepEqual(
    sourceUses(both, a.id, 55).map((x) => [x.a, x.b]),
    [
      [101, 114],
      [220, 233],
    ],
  )
  const gap = edit(q, { type: 'openSequence', id: inside.id })
  const shortened = edit(edit(gap, { type: 'clear' }), { type: 'closeSequence' })
  assert.throws(() => matchSource(shortened, 0))
  assert.deepEqual(sourceUses(shortened, a.id, 55), [])
})
