import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit, validate, stop } from '../src/model.ts'
import { fitSequence } from '../src/fit-sequence.ts'
import { parseCommands } from '../src/quick.ts'
import { plan } from '../src/commands.ts'

function setup(content = 170) {
  const p = blank()
  p.assets = [{ id: 'a', kind: 'video', frames: 400, hasSound: true }]
  const inner = clip(p.assets[0], 0)
  const q = edit({ ...p, clips: [{ ...inner, len: 200 }] }, { type: 'nest', ids: [inner.id], name: '현장' })
  const original = q.clips[0]
  const c = {
    ...original,
    start: 10,
    len: 90,
    offset: 30,
    fadeOut: { a: 108, b: 120, curve: 'power' },
    volume: [
      { frame: 31, db: -4 },
      { frame: 200, db: 0 },
    ],
  }
  const after = { ...clip(p.assets[0], 100), len: 100, group: 'g' }
  const linked = { ...clip(p.assets[0], 100, 'A1'), len: 100, group: 'g' }
  const untouched = { ...original, id: 'second', start: 230, len: 200 }
  const project = validate({
    ...q,
    clips: [c, after, linked, untouched],
    sequences: [{ ...q.sequences[0], clips: [{ ...inner, len: content }] }],
    markers: [201],
  })
  return { project, c, op: { type: 'fitSequence', id: c.id, shift: true }, after, linked, untouched }
}
test('fit one trimmed sequence and preserve its start, linked A/V spacing, fade duration, markers and keys', () => {
  const { project: p, c, op, untouched } = setup()
  const next = edit(p, op)
  assert.deepEqual(
    next.clips.map((x) => [x.start, x.offset, x.len]),
    [
      [10, 30, 140],
      [150, 0, 100],
      [150, 0, 100],
      [280, 0, 200],
    ],
  )
  assert.equal(next.clips[3].sequence, untouched.sequence)
  assert.deepEqual(next.clips[0].fadeOut, { a: 158, b: 170, curve: 'power' })
  assert.deepEqual(next.clips[0].volume, c.volume)
  assert.deepEqual(next.sequences, p.sequences)
  assert.deepEqual(next.markers, [201])
  assert.throws(() => edit(p, { ...op, shift: false }), /뒤 클립/)
  assert.throws(() => edit(next, op), /이미/)
  assert.equal(fitSequence(p, op).moved, 3)
  assert.deepEqual(parseCommands(p, c.id, 50, '시퀀스 내용 끝에 맞추기 뒤 컷 이동').project, next)
  assert.match(plan(p, [op]).changes[0], /\+50프레임.*뒤 3컷.*끝 페이드/)
})
test('trim empty tails without moving other placements and reject empty sources', () => {
  const { project: p, c, op } = setup(85)
  const next = edit(p, { type: 'fitSequence', id: c.id })
  assert.equal(next.clips[0].len, 55)
  assert.deepEqual(next.clips.slice(1), p.clips.slice(1))
  assert.equal(next.sequences[0].frames, 200)
  assert.throws(() => edit(setupAt(p, 30), op), /내부 클립/)
  assert.throws(() => edit(setupAt(p, 36), op), /페이드/)
  assert.throws(() => edit(p, { ...op, shift: 1 }), /이동/)
})
function setupAt(p, frames) {
  return {
    ...p,
    sequences: p.sequences.map((s) => ({ ...s, clips: s.clips.map((c) => ({ ...c, len: frames })) })),
  }
}
test('reject locked groups, collisions and broken transitions without normalizing them away', () => {
  const { project: p, c, op } = setup(85)
  assert.throws(() => edit({ ...p, locks: { A1: true } }, op), /잠겨/)
  assert.throws(() => edit({ ...p, locks: { V1: true } }, op), /잠금/)
  const occupied = { ...clip(p.assets[0], 0, 'A1'), len: 100 }
  assert.throws(() => edit({ ...p, clips: p.clips.concat(occupied) }, op), /겹칩/)
  const q = edit(p, { type: 'transition', id: c.id, kind: 'dissolve', frames: 18 })
  assert.throws(() => edit(q, { ...op, shift: false }), /영상 전환/)
  const next = edit(q, op)
  assert.equal(stop(next.clips[0]), next.clips[1].start)
  assert.deepEqual(next.clips[0].exit, q.clips[0].exit)
  assert.throws(() => edit(setupAt(q, 45), op), /영상 전환/)
})
