import test from 'node:test'
import assert from 'node:assert/strict'
import { clip, blank, edit, validate } from '../src/model.ts'
import { plan } from '../src/commands.ts'
import { parseCommands } from '../src/quick.ts'
import { sky, validGradient } from '../src/gradient.ts'
import { sampleGradient, gradientKey, clock } from '../src/gradient-keys.ts'

const source = { id: 'a', kind: 'video', frames: 300, hasSound: false, name: 'a' }
const key = (frame, x) => ({ frame, x1: x, x2: x, y1: 10, y2: 90, hold: x / 2 })
const gradient = { ...sky, keys: [key(0, 0), key(100, 100), key(200, 0)] }
const c = { ...clip(source, 30), offset: 40, len: 81, grade: { gradient } }
const id = c.id
const p = validate({ ...blank(), assets: [source, { ...source, id: 'b' }], clips: [c] })
const at = (c, f) => sampleGradient(c.grade.gradient, clock(c, f, 0.5))
test('source clock follows half frames, trims, cuts, source replacement and frame hold', () => {
  assert.equal(at(c, 30).x1, 40)
  assert.equal(at(c, 30.5).x1, 40.5)
  assert.equal(at(c, 100).hold, 45)
  const cut = edit(p, { type: 'split', id, frame: 70 })
  const moved = edit(p, { type: 'replaceSource', id, asset: 'b', offset: 5 }).clips[0]
  assert.equal(moved.grade.gradient.keys[0].frame, -35)
  for (let f = 30; f < 111; f += 0.5) {
    const expected = at(c, f).x1
    assert.equal(at(cut.clips[+(f >= 70)], f).x1, expected)
    assert.equal(at(moved, f).x1, expected)
  }
  const frozen = edit(p, { type: 'hold', id, frame: 56, frames: 26 }).clips.find((x) => x.clock?.from === 0)
  assert.equal(frozen.grade.gradient.keys, undefined)
  assert.equal(frozen.grade.gradient.x1, at(c, 56).x1)
})
test('changing a visible key preserves trimmed handles, changing mask type keeps positions', () => {
  const first = gradientKey(c, 72, 'set', { ...gradient, x1: 43 })
  assert.deepEqual(
    first.keys.map((k) => k.frame),
    [0, 82, 100, 200],
  )
  assert.equal(first.keys[1].x1, 43)
  const layer = parseCommands(p, id, 72, '그라데이션 키 추가\n그라데이션 방사형\n그라데이션 반전').project
  const next = layer.clips[0].grade.gradient
  assert.equal(next.kind, 'radial')
  assert.equal(next.reverse, true)
  assert.deepEqual(
    next.keys.map((k) => k.frame),
    [0, 82, 100, 200],
  )
  assert.deepEqual(
    parseCommands(layer, id, 72, '그라데이션 키 삭제').project.clips[0].grade.gradient.keys,
    gradient.keys,
  )
  assert.throws(() => gradientKey(c, 72, 'remove'), /키가/)
  assert.throws(() => gradientKey(c, 111, 'set'), /클립 안/)
  assert.equal(gradientKey(c, 70, 'clear').x1, 80)
})
test('attribute paste and duration changes map only the visible keys onto the new length', () => {
  const dest = { ...clip(source, 120), offset: 10, len: 41 }
  const q = edit(
    { ...p, clips: [c, dest] },
    { type: 'pasteAttributes', sourceId: id, ids: [dest.id], fields: ['grade'] },
  )
  const shifted = edit(p, { type: 'fitDuration', id, frames: 41 })
  for (const changed of [q.clips[1], shifted.clips[0]]) {
    assert.equal(changed.len, 41)
    assert.deepEqual(
      changed.grade.gradient.keys.map((k) => k.frame),
      [0, 30, 40].map((n) => n + changed.offset),
    )
    for (const n of [0, 15, 30, 40])
      assert.equal(at(changed, changed.start + n).x1, at(c, c.start + 2 * n).x1)
  }
})
test('crossing handles never create a degenerate gradient, tool and file inputs reject invalid keys', () => {
  const k = key(0, 50)
  const crossed = { ...sky, keys: [k, { ...k, frame: 100, y1: 90, y2: 10 }] }
  for (let i = 0; i < 101; i += 0.25) assert.ok(validGradient(sampleGradient(crossed, i)))
  for (const keys of [
    [],
    [k, k],
    [{ ...k, frame: 3.5 }],
    [{ ...k, hold: 100 }],
    [{ ...k, y1: 90 }],
    Array.from({ length: 513 }, (_, i) => key(i, 30)),
  ]) {
    const bad = { ...gradient, keys }
    assert.throws(() => validate({ ...p, clips: [{ ...c, grade: { gradient: bad } }] }))
    assert.throws(() => plan(p, [{ type: 'grade', id, patch: { gradient: bad } }]))
  }
})
