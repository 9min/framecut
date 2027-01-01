import assert from 'node:assert/strict'
import test from 'node:test'
import { blank, clip, edit, validate } from '../src/model.ts'
import { sourceTime } from '../src/retime.ts'
import { cameraRun } from '../src/multicam.ts'
import { micSpan } from '../src/camera-audio.ts'
import { plan } from '../src/commands.ts'
import { parseCommands } from '../src/quick.ts'
import { viewRequest } from '../src/view-commands.ts'

const p = blank()
p.assets = ['a', 'b', 'c', 'd'].map((id) => ({
  id,
  name: id,
  kind: 'video',
  frames: 350,
  hasSound: id !== 'd',
}))
const master = { ...clip(p.assets[0], 36), offset: 21, len: 240 }
p.clips = [master]
const angles = [
  { id: 'a', delta: 0 },
  { id: 'b', delta: 3, drift: { a: 21, b: 260, change: 6 } },
  { id: 'c', delta: -39 },
  { id: 'd', delta: 0 },
]
const cuts = [36, 76, 136].map((frame, i) => ({ frame, camera: i + 1 }))
const q = edit(p, { type: 'multicam', angles, id: master.id, cuts })
const id = q.clips[1].id
const op = { type: 'cameraAudio', id, cameras: [1, 2, 3], listen: 2 }
test('separate microphones preserve the run, video selection and continuous audio time under drift', () => {
  const { project, changes } = plan(q, [op])
  assert.match(changes[0], /2번 → A2.*싱크 보정/)
  const r = validate(JSON.parse(JSON.stringify(project)))
  assert.deepEqual(cameraRun(r, r.clips[2]).cuts, cuts)
  assert.ok(r.clips.slice(0, 3).every((c) => c.muted))
  assert.ok(q.clips.every((c) => !c.muted))
  assert.deepEqual(
    r.clips.slice(3).map((c) => [c.asset, c.lane, c.start, c.offset, c.len, c.muted]),
    [
      ['a', 'A1', 36, 21, 240, true],
      ['b', 'A2', 36, 0, 240, false],
      ['c', 'A3', 54, 0, 222, true],
    ],
  )
  const s = r.clips[4]
  for (const t of [0, 24.125, 84.3125, 239, 240])
    assert.ok(Math.abs(sourceTime(s, t) - (24 + (t * 245) / 239)) < 1e-8)
  const invalid = structuredClone(r)
  invalid.clips[4].clock.from = invalid.clips[4].clock.to = String(s.clock.from)
  assert.throws(() => validate(invalid))
  invalid.clips[4].clock.to = s.clock.to
  invalid.clips[4].clock.from = s.clock.from + 0.0001
  assert.throws(() => validate(invalid))
  const split = edit(r, { type: 'split', id: s.id, frame: 178 })
  const right = split.clips.find((c) => c.lane === 'A2' && c.start === 178)
  assert.equal(sourceTime(right, right.offset), sourceTime(s, 142))
  assert.throws(() => edit(r, op), /이미/)
})
test('keep audio by default, never mute on a partial replacement, honor available tracks and mixer settings', () => {
  const muted = parseCommands(q, id, 36, '멀티캠 전체 오디오 가져오기').project
  assert.equal(muted.clips.length, 6)
  assert.deepEqual(
    muted.clips.map((c) => c.muted),
    [false, false, false, true, true, true],
  )
  const only = parseCommands(q, id, 36, '멀티캠 2번 소리 사용').project
  assert.equal(only.clips[3].asset, 'b')
  assert.deepEqual(
    only.clips.map((c) => c.muted),
    [true, true, true, false],
  )
  assert.deepEqual(viewRequest('멀티캠 오디오 열기'), { type: 'open_panel', name: 'cameraAudio' })
  assert.throws(() => edit(q, { ...op, listen: 3 }), /전체 구간/)
  assert.throws(() => edit(q, { ...op, cameras: [1, 1] }))
  assert.throws(() => edit(q, { ...op, cameras: [4], listen: 4 }), /겹치는/)
  assert.throws(() => edit(q, { ...op, cameras: [1] }))
  const solo = edit(q, { type: 'mixer', bus: 'V1', patch: { solo: true } })
  assert.throws(() => edit(solo, op), /솔로/)
  const locked = edit(q, { type: 'lock', lane: 'A1' })
  assert.equal(edit(locked, op).clips.at(3).lane, 'A2')
  assert.throws(() => edit(edit(q, { type: 'lock', lane: 'V1' }), op), /잠금/)
  const crowded = structuredClone(q)
  crowded.tracks = { order: ['V1', ...Array.from({ length: 8 }, (_, i) => 'A' + (i + 1))], names: {} }
  for (let i = 2; i <= 8; i++) crowded.locks['A' + i] = true
  assert.throws(() => edit(crowded, op), /부족/)
  assert.equal(crowded.clips.length, 3)
})
test('continuous microphone coverage never reads past the source or invents an extra end frame', () => {
  for (const change of [-24, -1, 1, 18, 50])
    for (const delta of [-70, 0, 3, 80]) {
      const span = micSpan({ id: 'b', delta, drift: { a: 21, b: 260, change } }, master, 276, 240)
      const rate = 1 + change / 239
      const first = 21 + delta
      assert.ok(span.start >= 36 && span.start + span.len <= 276)
      const from = first + (span.start - 36) * rate
      const to = from + span.len * rate
      assert.ok(from >= -1e-8 && to <= 240 + 1e-8)
      assert.ok(Math.abs(span.clock.lo - from) < 1e-8 && Math.abs(span.clock.hi - to) < 1e-8)
      assert.ok(span.start === 36 || from < rate)
      assert.ok(span.start + span.len === 276 || to + rate > 240)
    }
})
