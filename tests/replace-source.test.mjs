import assert from 'node:assert/strict'
import test from 'node:test'
import { clip, blank, edit, validate } from '../src/model.ts'
import { parseCommands } from '../src/quick.ts'
import { plan } from '../src/commands.ts'
import { pictureTime, sourceTime } from '../src/retime.ts'
import { pose } from '../src/motion.ts'
import { fadeLevel } from '../src/fades.ts'
import { speedPartner } from '../src/audio-edits.ts'
const a = { id: 'a', name: 'A.mp4', kind: 'video', frames: 300, hasSound: true }
const b = { ...a, id: 'b', name: 'Other B.mp4', frames: 190 }
const c = {
  ...clip(a, 60),
  len: 120,
  offset: 80,
  temperature: 9,
  exposure: 0.3,
  gain: -3,
  motion: [0, 90, 170, 220].map((frame, i) => ({
    frame,
    x: 20 * i,
    y: 0,
    scale: 100,
    angle: 4,
    opacity: 90,
    curve: 'smooth',
  })),
  fadeIn: { a: 25, b: 107 },
  fadeOut: { a: 162, b: 221 },
  volume: [
    { frame: 10, db: -12 },
    { frame: 124, db: 3 },
    { frame: 231, db: -8 },
  ],
}
const p = validate({ ...blank(), assets: [a, b], clips: [c, clip(a, 180)] })
const op = { type: 'replaceSource', id: c.id, asset: 'b', offset: 0 }
function sameEffects(prev, next) {
  assert.equal(next.id, prev.id)
  assert.equal(next.len, prev.len)
  assert.equal(next.start, prev.start)
  assert.equal(next.temperature, prev.temperature)
  assert.equal(next.gain, prev.gain)
  assert.equal(next.exposure, prev.exposure)
  for (let f = 0; f < prev.len; f += 0.5) {
    const tick = prev.start + f
    const { frame: one, ...before } = pose(prev, tick, 0.5)
    const { frame: two, ...after } = pose(next, tick, 0.5)
    assert.equal(one - prev.offset, two - next.offset)
    assert.deepEqual(before, after)
    assert.equal(fadeLevel(prev, prev.offset + f), fadeLevel(next, next.offset + f))
  }
}
test('replace a single use, align by source mark or playhead, preserve trimmed animation and fades at 60p', () => {
  const start = plan(p, [op])
  assert.match(start.changes[0], /Other B.mp4.*길이와 효과 유지/)
  const q = validate(JSON.parse(JSON.stringify(start.project)))
  assert.equal(q.clips[0].asset, 'b')
  assert.equal(q.clips[0].offset, 0)
  assert.deepEqual(q.clips[1], p.clips[1])
  sameEffects(c, q.clips[0])
  const placed = parseCommands(p, c.id, 90, '원본 교체 Other B.mp4 40프레임 헤드 맞춤').project
  assert.equal(placed.clips[0].offset, 10)
  sameEffects(c, placed.clips[0])
  assert.equal(parseCommands(p, c.id, 90, '원본 교체 Other B.mp4 1초').project.clips[0].offset, 30)
  assert.throws(() => edit(p, { ...op, frame: 101, offset: 40 }), /1프레임/)
  assert.throws(() => edit(p, { ...op, frame: 180 }), /헤드/)
  assert.throws(() => edit(p, { ...op, offset: 71 }), /1프레임/)
  assert.throws(() => edit({ ...p, assets: [a, { ...b, hasSound: false }] }, op), /소리가/)
  assert.throws(() => edit({ ...p, locks: { V1: true } }, op), /잠/)
  assert.equal(c.offset, 80)
  const dissolve = edit(p, { type: 'transition', id: c.id, kind: 'dissolve', frames: 12 })
  const exchanged = edit(dissolve, op)
  assert.deepEqual(exchanged.clips[0].exit, dissolve.clips[0].exit)
  assert.equal(exchanged.clips[0].exit.target, p.clips[1].id)
  const tooFar = -2592001
  for (const patch of [
    { motion: [{ ...c.motion[0], frame: tooFar }] },
    { fadeIn: { a: tooFar, b: 11 } },
    { volume: [{ frame: tooFar, db: 0 }] },
  ])
    assert.throws(() => validate({ ...p, clips: [{ ...c, ...patch }] }))
})
test('splitting a ramp and replacing its visible span retains direction and pitch, including internal alignment', () => {
  for (const reverse of [true, false]) {
    const clock = { lo: 0, hi: 300, from: 50, to: 150, duration: 300, reverse, preservePitch: true }
    const original = { ...c, clock }
    const before = validate({ ...p, clips: [original] })
    const out = edit(before, op).clips[0]
    assert.equal(out.clock.reverse, reverse)
    assert.equal(out.clock.preservePitch, true)
    assert.equal(out.clock.duration, 120)
    sameEffects(original, out)
    const boundary = Math.floor(Math.min(sourceTime(original, 80), sourceTime(original, 200)))
    for (let f = 0; f <= 120; f += 0.5)
      assert.ok(Math.abs(sourceTime(out, f) - (sourceTime(original, f + 80) - boundary)) < 1e-7)
    const anchor = Math.floor(pictureTime(out, 50)) + 12
    const other = edit(before, { ...op, offset: anchor, frame: 110 }).clips[0]
    assert.equal(Math.floor(pictureTime(other, other.offset + 50)), anchor)
  }
})
test('replace both linked channels together or neither, including locks and same-file aliases', () => {
  const input = plan({ ...blank(), assets: [a, b] }, [
    { type: 'place', mode: 'overwrite', asset: 'a', frame: 60, offset: 45, len: 80, lane: 'V1', audio: 'A1' },
  ]).project
  const video = input.clips.find((x) => x.lane === 'V1')
  const audio = speedPartner(input, video)
  for (const id of [video.id, audio.id]) {
    const result = edit(input, { ...op, id })
    const first = result.clips[0]
    assert.equal(speedPartner(result, first).asset, 'b')
    assert.equal(first.offset, 0)
  }
  assert.throws(() => edit({ ...input, locks: { A1: true } }, { ...op, id: video.id }), /잠/)
  assert.ok(input.clips.every((x) => x.asset === 'a'))
  const image = { id: 'i', name: 'one.jpg', kind: 'image', frames: 90 }
  const other = { ...image, id: 'j', name: 'two.jpg' }
  const photo = clip(image, 120)
  const still = validate({ ...blank(), assets: [image, other], clips: [photo] })
  const q = edit(still, { ...op, id: photo.id, asset: 'j' })
  assert.equal(q.clips[0].asset, 'j')
  assert.equal(q.clips[0].len, photo.len)
})
