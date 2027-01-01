import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit, validate } from '../src/model.ts'
import { parseCommands } from '../src/quick.ts'
import { plan } from '../src/commands.ts'
import { rateLabel, sourceTime, pictureTime } from '../src/retime.ts'
const source = { id: 'a', name: 'A.mp4', kind: 'video', hasSound: true, frames: 300 }
const p = validate({ ...blank(), assets: [source], clips: [clip(source, 0), clip(source, 300)] })
const id = p.clips[0].id
test('decimal speeds, ramps and exact durations preserve both source boundaries and support reverse', () => {
  for (const from of [25.03, 99.9, 100.1, 127.05, 30000 / 197, 399.999]) {
    const r = plan(p, [{ type: 'speed', id, from, reverse: true }]).project
    const x = r.clips[0]
    assert.equal(x.len, Math.round(30000 / from))
    assert.equal(x.len, r.clips[1].start)
    assert.equal(x.clock.from, from)
    assert.match(rateLabel(x.clock), /^◀ /)
    assert.equal(pictureTime(x, 0), 299)
    const changed = edit(r, { type: 'fitDuration', id, frames: 197, preservePitch: true })
    const c = changed.clips[0]
    assert.equal(c.clock.from, 30000 / 197)
    assert.equal(c.len, 197)
    assert.equal(c.clock.reverse, true)
    assert.equal(c.clock.preservePitch, true)
    assert.equal(sourceTime(c, 197), 0)
    const forward = parseCommands(changed, id, 0, '정방향').project.clips[0]
    assert.equal(forward.len, 197)
    assert.equal(forward.clock.reverse, false)
  }
  const cmd = parseCommands(p, id, 0, '속도 70.25%에서 112.5% 음높이 유지').project
  assert.equal(cmd.clips[0].clock.to, 112.5)
  assert.equal(cmd.clips[0].clock.from, 70.25)
  const timed = parseCommands(cmd, id, 0, '길이 맞추기 7.5초').project.clips[0]
  assert.equal(timed.len, 225)
  assert.equal(timed.clock.from, timed.clock.to)
  assert.equal(timed.clock.preservePitch, true)
  assert.equal(parseCommands(p, id, 0, '길이 맞추기 197프레임').project.clips[0].len, 197)
})
test('fit a trimmed part of a ramp, preserve the visible extent and reject impossible durations atomically', () => {
  const r = edit(p, { type: 'speed', id, from: 90.5, to: 115.75 })
  const trimmed = edit(r, { type: 'change', id, patch: { offset: 40, len: 157 } })
  const raw = trimmed.clips[0]
  const result = plan(trimmed, [{ type: 'fitDuration', id, frames: 170, ripple: false }]).project
  const out = result.clips[0]
  assert.equal(out.len, 170)
  assert.equal(out.clock.lo, sourceTime(raw, 40))
  assert.equal(out.clock.hi, sourceTime(raw, 197))
  assert.equal(result.clips[1].start, trimmed.clips[1].start)
  for (const frames of [NaN, 0, 1, 70, 1201, 155.3])
    assert.throws(() => edit(p, { type: 'fitDuration', id, frames }))
  for (const from of [NaN, Infinity, '100', -1, 24.999, 400.01])
    assert.throws(() => edit(p, { type: 'speed', id, from }))
  assert.throws(() => plan(p, [{ type: 'fitDuration', id, frames: 500, ripple: false }]))
  assert.equal(p.clips[0].len, 300)
})
