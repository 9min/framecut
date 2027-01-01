import test from 'node:test'
import assert from 'node:assert/strict'
import { clip, blank, edit, validate } from '../src/model.ts'
import { matchSource } from '../src/match.ts'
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
