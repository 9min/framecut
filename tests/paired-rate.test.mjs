import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit, validate } from '../src/model.ts'
import { plan } from '../src/commands.ts'
import { parseCommands } from '../src/quick.ts'
import { audioPairs, speedPartner } from '../src/audio-edits.ts'
const asset = { id: 'a', name: 'A.mp4', kind: 'video', hasSound: true, frames: 300 }
const start = validate({
  ...blank(),
  assets: [asset],
  clips: [clip(asset, 120), clip(asset, 120, 'A1'), clip(asset, 120, 'V2')],
})
const p = plan(start, [
  { type: 'place', mode: 'overwrite', asset: 'a', lane: 'V1', audio: 'A1', frame: 0, offset: 30, len: 120 },
]).project
const at = (project, lane, first = true) =>
  project.clips.find((c) => c.lane === lane && (c.start === 0) === first)
const v = at(p, 'V1'),
  a = at(p, 'A1')
test('linked rate and duration edits follow either lane and ripple each track once', () => {
  assert.equal(speedPartner(p, v), a)
  assert.equal(speedPartner(p, a), v)
  const { project: r, changes } = plan(p, [
    { type: 'speed', id: v.id, from: 150, reverse: true, preservePitch: true },
  ])
  assert.match(changes[0], /A1 연결 클립도 변경.*두 트랙/)
  for (const lane of ['V1', 'A1']) {
    const c = at(r, lane)
    assert.equal(c.len, 80)
    assert.equal(c.clock.reverse, true)
    assert.equal(c.clock.preservePitch, true)
    assert.equal(at(r, lane, false).start, 80)
  }
  assert.equal(at(r, 'V2', false).start, 120)
  const t = plan(r, [{ type: 'fitDuration', id: a.id, frames: 157, linked: true }])
  assert.match(t.changes[0], /V1 연결 클립도 변경/)
  const q = t.project
  assert.equal(at(q, 'V1').len, 157)
  assert.deepEqual(at(q, 'V1').clock, at(q, 'A1').clock)
  assert.equal(audioPairs(q, [at(q, 'V1'), at(q, 'A1')])[0].drift, 0)
  for (const lane of ['A1', 'V1']) assert.equal(at(q, lane, false).start, 157)
  const ramp = parseCommands(p, v.id, 0, '속도 90.5%에서 140.75%').project
  assert.deepEqual(at(ramp, 'A1').clock, at(ramp, 'V1').clock)
  assert.equal(at(ramp, 'A1').clock.to, 140.75)
})
test('paired rate changes respect locks, collisions and explicit opt-out, leaving split edits alone', () => {
  const op = { type: 'fitDuration', id: v.id, frames: 91 }
  const locked = { ...p, locks: { A1: true } }
  assert.throws(() => edit(locked, op), /잠/)
  const separate = edit(locked, { ...op, linked: false })
  assert.equal(at(separate, 'A1').len, 120)
  assert.equal(at(separate, 'V1').len, 91)
  assert.equal(speedPartner(separate, at(separate, 'V1')), undefined)
  assert.throws(() => edit(separate, { ...op, linked: true }), /분리 오디오/)
  const fixed = edit(p, { ...op, ripple: false })
  for (const lane of ['A1', 'V1']) assert.equal(at(fixed, lane, false).start, 120)
  const gap = { ...p, clips: p.clips.filter((x) => x.lane !== 'V1' || !x.start) }
  assert.throws(() => edit(gap, { ...op, frames: 129, ripple: false }))
  for (const patch of [{ len: 98 }, { offset: 31 }, { group: undefined }]) {
    const q = validate({ ...p, clips: p.clips.map((c) => (c === a ? { ...c, ...patch } : c)) })
    assert.equal(speedPartner(q, v), undefined)
    const r = edit(q, op)
    assert.deepEqual(at(r, 'A1'), at(q, 'A1'))
  }
  assert.equal(at(p, 'V1').len, 120)
  assert.equal(at(p, 'A1').len, 120)
})
