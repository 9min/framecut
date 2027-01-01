import assert from 'node:assert/strict'
import test from 'node:test'
import { blank, clip, edit, duration, parseTc, tc, validate } from '../src/model.ts'
const project = () => {
  const p = blank()
  p.assets = ['a', 'b'].map((id) => ({ id, kind: 'video', frames: 300, hasSound: true }))
  p.clips = p.assets.map((a, i) => clip(a, 300 * i))
  return p
}
test('ripple retains original media and half-open time ranges', () => {
  const p = project()
  const c = edit(p, { type: 'ripple', a: 90, b: 150 })
  assert.equal(duration(p), 600)
  assert.equal(duration(c), 540)
  assert.deepEqual(
    c.clips.map((x) => [x.start, x.offset, x.len]),
    [
      [0, 0, 90],
      [90, 150, 150],
      [240, 0, 300],
    ],
  )
})
test('split works after a previous trim and refuses zero-length clips', () => {
  const p = project(),
    id = p.clips[0].id
  const c = edit(p, { type: 'change', id, patch: { offset: 7, len: 293 } })
  const d = edit(c, { type: 'split', id, frame: 15 })
  assert.equal(d.clips[2].offset, 22)
  assert.throws(() => edit(d, { type: 'split', id, frame: 15 }))
})
test('locks preserve linked media and reject changes', () => {
  const p = project(),
    id = p.clips[0].id
  const c = edit(p, { type: 'lock', lane: 'V1' })
  assert.throws(() => edit(c, { type: 'remove', id }))
  assert.deepEqual(edit(c, { type: 'ripple', a: 1, b: 299 }).clips, p.clips)
})
test('timecode round trip', () => {
  for (const i of [0, 1, 29, 30, 55, 108000, 1999999]) assert.equal(parseTc(tc(i)), i)
  assert.equal(parseTc('02:15'), 4050)
})
test('overlaps and off-source edits rejected atomically', () => {
  const p = project()
  assert.throws(() => edit(p, { type: 'change', id: p.clips[1].id, patch: { start: 280 } }))
  assert.throws(() => edit(p, { type: 'slip', id: p.clips[0].id, delta: 10 }))
  validate(p)
})
test('random removals match an independent list of source frames', () => {
  for (let i = 0; i < 400; i++) {
    const p = project(),
      a = (i * 743) % 599,
      b = a + 1 + ((i * 101) % (599 - a))
    const q = edit(p, { type: 'ripple', a, b })
    const expanded = q.clips.flatMap((c) =>
      Array.from({ length: c.len }, (_, k) => c.offset + k + (c.asset === 'b' ? 300 : 0)),
    )
    assert.deepEqual(
      expanded,
      Array.from({ length: 600 }, (_, j) => j).filter((n) => n < a || n >= b),
    )
  }
})
