import assert from 'node:assert/strict'
import test from 'node:test'
import { clip, blank, edit, validate } from '../src/model.ts'
import { plan } from '../src/commands.ts'
import { parseCommands } from '../src/quick.ts'
import { fadeLevel } from '../src/fades.ts'
const a = { id: 'left', name: 'voice', kind: 'video', frames: 300, hasSound: true }
const b = { ...a, id: 'right', kind: 'audio', name: 'music' }
const left = { ...clip(a, 0), offset: 10, len: 120, fadeIn: { a: 10, b: 30 }, gain: -1 }
const right = { ...clip(b, 60, 'A1'), offset: 50, len: 180, fadeOut: { a: 180, b: 230, curve: 'quadratic' } }
const p = validate({ ...blank(), assets: [a, b], clips: [left, right] })
const ids = [right.id, left.id]
const op = { type: 'audioCrossfade', ids }
const cmd = (s, p0 = p) => parseCommands(p0, right.id, 60, s, ids).project
test('two partial overlaps have complementary levels, preserve the outer ramps and all timing', () => {
  const before = structuredClone(p)
  const { project: q, changes } = plan(p, [op])
  assert.match(changes[0], /V1 → A1 · 일정 파워/)
  assert.deepEqual(q.clips, [
    { ...left, fadeOut: { a: 70, b: 130, curve: 'power' } },
    { ...right, fadeIn: { a: 50, b: 110, curve: 'power' } },
  ])
  for (const curve of ['power', 'linear', 'smooth']) {
    const [x, y] = edit(q, { ...op, curve }).clips
    for (let i = 0; i <= 60 * 4; i++) {
      const v = fadeLevel(x, 70 + i / 4),
        u = fadeLevel(y, 50 + i / 4)
      assert.ok(Math.abs((curve === 'power' ? v * v + u * u : v + u) - 1) < 1e-12)
    }
  }
  assert.deepEqual(p, before)
  assert.deepEqual(
    cmd('교차 페이드 제거', q).clips.map((c) => JSON.parse(JSON.stringify(c))),
    JSON.parse(JSON.stringify(p.clips)),
  )
  assert.deepEqual(cmd('오디오 크로스페이드 S자').clips, edit(p, { ...op, curve: 'smooth' }).clips)
})
test('reject ambiguous overlaps, locked tracks, inactive sound media and removal of unrelated fades', () => {
  for (const start of [0, 120, 125])
    assert.throws(() => edit({ ...p, clips: [left, { ...right, start }] }, op), /겹치/)
  for (const patch of [{ lane: 'V1' }, { len: 55 }, { clock: { from: 0 } }, { asset: 'missing' }])
    assert.throws(() => edit({ ...p, clips: [left, { ...right, ...patch }] }, op), /겹치/)
  for (const lane of ['V1', 'A1']) assert.throws(() => edit({ ...p, locks: { [lane]: true } }, op), /잠겨/)
  assert.throws(() => edit(p, { ...op, curve: 'none' }), /일치/)
  assert.throws(() => edit(p, { ...op, ids: [left.id, left.id] }))
  assert.throws(() => plan(p, [{ ...op, ids: [...ids, ids[0]] }]))
  assert.throws(() => plan(p, [{ ...op, curve: 'quadratic' }]))
})
test('never erase an existing independent ramp implicitly, even if the visible duration matches', () => {
  const first = { ...left, fadeOut: { a: 70, b: 140, curve: 'smooth' } }
  const r = { ...p, clips: [first, right] }
  assert.throws(() => cmd('교차 페이드', r), /덮어/)
  assert.throws(() => edit(r, { ...op, curve: 'none', replace: true }), /일치/)
  const q = cmd('교차 페이드 선형 덮어쓰기', r)
  assert.deepEqual(q.clips[0].fadeOut, { a: 70, b: 130 })
  assert.deepEqual(q.clips[1].fadeIn, { a: 50, b: 110 })
  assert.equal(first.fadeOut.b, 140)
})
