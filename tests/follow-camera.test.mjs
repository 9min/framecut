import assert from 'node:assert/strict'
import test from 'node:test'
import { blank, clip, edit, validate } from '../src/model.ts'
import { cameraRun } from '../src/multicam.ts'
import { projectMic } from '../src/camera-mic.ts'
import { followPlan } from '../src/camera-audio.ts'
import { audioPlan } from '../src/audio-plan.ts'
import { plan } from '../src/commands.ts'
import { parseCommands } from '../src/quick.ts'

const p = blank()
p.assets = ['a', 'b', 'c', 'd'].map((id) => ({
  id,
  name: id + '.mp4',
  kind: 'video',
  frames: 350,
  hasSound: id !== 'd',
  info: { channels: 2 },
}))
const master = {
  ...clip(p.assets[0], 36),
  offset: 21,
  len: 240,
  gain: -2,
  volume: [
    { frame: 21, db: -6 },
    { frame: 110, db: 6 },
  ],
  fadeIn: { a: 21, b: 90, curve: 'smooth' },
  fadeOut: { a: 140, b: 261 },
}
p.clips = [master]
const angles = [
  { id: 'a', delta: 0 },
  { id: 'b', delta: 3, drift: { a: 21, b: 260, change: 6 } },
  { id: 'c', delta: -39 },
  { id: 'd', delta: 0 },
]
const cuts = [36, 76, 136, 196].map((frame, i) => ({ frame, camera: i + 1 }))
const q = edit(p, { type: 'multicam', angles, id: master.id, cuts })
const id = q.clips[1].id
const op = { type: 'followCameraAudio', id, on: true }
const on = validate(JSON.parse(JSON.stringify(edit(q, op))))
const sounds = (p) =>
  audioPlan(p, 0, 400)
    .block(0, 400)
    .map((e) => e.clip)
    .sort((a, b) => a.start - b.start)
const mics = (p) => sounds(p).map((c) => c.asset)
test('follow the pictured camera across a run, use the reference when a shot has no mic', () => {
  assert.deepEqual(mics(q), ['a', 'a', 'a', 'a'])
  assert.deepEqual(mics(on), ['a', 'b', 'c', 'a'])
  assert.deepEqual(cameraRun(on, on.clips[3]).cuts, cuts)
  const { changes } = plan(q, [op])
  assert.match(changes[0], /4컷.*기준 소리 대체 1컷/)
  assert.deepEqual(mics(parseCommands(on, id, 78, '멀티캠 기준 소리 유지').project), mics(q))
  assert.deepEqual(mics(parseCommands(q, id, 78, '카메라 따라 소리 전환').project), mics(on))
  assert.throws(() => edit(edit(q, { type: 'lock', lane: 'V1' }), op), /잠금/)
  assert.throws(() => edit(q, { type: 'change', id, patch: { followAudio: true } }))
  assert.throws(() => edit(p, { ...op, id: master.id }), /멀티캠/)
  assert.throws(() => validate({ ...p, clips: [{ ...master, followAudio: true }] }), /멀티캠/)
  const alt = on.clips[1]
  assert.equal(projectMic(alt, { ...p.assets[1], frames: 110 }), alt)
  assert.equal(followPlan(on, alt).fallback, 1)
})
test('audio drift, automation and fades use the same clock after nesting, detach, split and flatten', () => {
  const clips = sounds(on)
  const b = clips[1],
    c = clips[2]
  assert.equal(b.clock.from, 100 * (1 + 6 / 239))
  assert.ok(Math.abs(b.clock.lo - (64 + (40 * 6) / 239)) < 1e-8)
  for (const x of [b, c]) {
    const base = x.start - master.start + master.offset
    assert.equal(x.volume[0].frame - x.offset, master.volume[0].frame - base)
    assert.equal(x.fadeIn.a - x.offset, master.fadeIn.a - base)
    assert.equal(x.fadeOut.b - x.offset, master.fadeOut.b - base)
  }
  const nested = edit(on, { type: 'nest', ids: on.clips.map((c) => c.id) })
  const split = edit(on, { type: 'splitStereo', id })
  const detached = edit(on, { type: 'detachAudio', id })
  const flat = edit(on, { type: 'flattenCamera', id })
  assert.deepEqual(mics(nested), mics(on))
  assert.deepEqual(mics(flat), mics(on))
  assert.ok(flat.clips.every((c) => !c.followAudio && !c.rig))
  for (const sound of [sounds(nested)[1], flat.clips[5], detached.clips.at(-1), ...split.clips.slice(-2)])
    for (const k of ['asset', 'len', 'offset', 'clock', 'fadeIn', 'fadeOut', 'volume', 'gain'])
      assert.deepEqual(sound[k], b[k])
})
test('camera replacements and rolled edit points change the mic without creating extra tracks', () => {
  const rolled = edit(on, { type: 'cameraRoll', id, frame: 85, delta: 4 })
  assert.deepEqual(
    sounds(rolled).map((c) => c.start),
    [36, 80, 136, 196],
  )
  const replaced = edit(rolled, { type: 'cameraReplace', id, frame: 90, camera: 3 })
  assert.deepEqual(mics(replaced), ['a', 'c', 'a'])
  assert.deepEqual(
    replaced.clips.map((c) => c.lane),
    ['V1', 'V1', 'V1'],
  )
  const listen = edit(on, { type: 'cameraAudio', id, cameras: [1], listen: 1 })
  assert.ok(listen.clips.slice(0, 4).every((x) => x.muted && !x.followAudio))
  assert.deepEqual(mics(listen), ['a'])
})
test('a silent first camera leaves real gaps on flatten and can be restored after changing the mix', () => {
  const silent = structuredClone(on)
  silent.assets[0].hasSound = false
  const gain = edit(silent, { type: 'change', id, patch: { audioChannels: 'left' } })
  assert.deepEqual(mics(gain), ['b', 'c'])
  const flat = edit(gain, { type: 'flattenCamera', id })
  assert.deepEqual(mics(flat), mics(gain))
  const run = edit(silent, { type: 'flattenCamera', id })
  assert.deepEqual(
    run.clips.slice(4).map((c) => [c.asset, c.start, c.len]),
    [
      ['b', 76, 60],
      ['c', 136, 60],
    ],
  )
  assert.deepEqual(mics(edit(silent, { ...op, on: false })), [])
})

const fixed = { type: 'followCameraAudio', id, on: false, camera: 2 }
test('a fixed secondary recording follows sync even when switching the picture and changing camera numbers', () => {
  const locked = validate(JSON.parse(JSON.stringify(edit(on, fixed))))
  assert.deepEqual(mics(locked), ['b', 'b', 'b', 'b'])
  assert.ok(locked.clips.every((c) => c.pinnedMic === 'b' && !c.followAudio))
  assert.match(plan(q, [fixed]).changes[0], /2번 마이크 고정/)
  assert.deepEqual(mics(parseCommands(q, id, 70, '멀티캠 2번 마이크 고정').project), mics(locked))
  assert.deepEqual(mics(edit(locked, op)), mics(on))
  assert.deepEqual(mics(edit(locked, { ...fixed, camera: 1 })), mics(q))
  assert.deepEqual(mics(edit(locked, { type: 'nest', ids: locked.clips.map((x) => x.id) })), mics(locked))
  const replaced = edit(locked, { type: 'cameraReplace', id, frame: 90, camera: 3 })
  assert.deepEqual(mics(replaced), ['b', 'b', 'b'])
  const reordered = edit(locked, {
    type: 'multicam',
    id,
    angles: [angles[0], angles[2], angles[1], angles[3]],
    cuts: cuts.map((k) => ({ ...k, camera: [0, 1, 3, 2, 4][k.camera] })),
  })
  assert.deepEqual(mics(reordered), mics(locked))
  const regular = edit(locked, { type: 'flattenCamera', id })
  assert.deepEqual(mics(regular), ['b'])
  const [one] = sounds(regular)
  assert.equal(one.start, 36)
  assert.equal(one.len, 240)
  assert.equal(one.clock.lo, 24)
  assert.equal(one.clock.from, 100 * (1 + 6 / 239))
  for (const x of sounds(locked)) {
    assert.equal(
      x.volume[0].frame - x.offset,
      master.volume[0].frame - (x.start - master.start + master.offset),
    )
  }
})
test('fixed sound rejects a missing, short, muted, mismatched or removed recording instead of changing source', () => {
  for (const camera of [3, 4, 0, 5, 1.1]) assert.throws(() => edit(q, { ...fixed, camera }))
  assert.throws(() => edit(on, { ...fixed, on: true }), /번호/)
  const locked = edit(q, fixed)
  assert.throws(() => edit(locked, fixed), /이미/)
  assert.throws(
    () =>
      edit(locked, {
        type: 'multicam',
        id,
        angles: [angles[0], angles[2]],
        cuts: [cuts[0], { frame: 90, camera: 2 }],
      }),
    /고정 마이크/,
  )
  assert.throws(() => edit(locked, { type: 'change', id, patch: { pinnedMic: 'x' } }))
  for (const patch of [
    { pinnedMic: 'a' },
    { pinnedMic: 'unknown' },
    { pinnedMic: 'd' },
    { followAudio: true },
    { pinnedMic: 42 },
  ]) {
    const invalid = structuredClone(locked)
    Object.assign(invalid.clips[1], patch)
    assert.throws(() => validate(invalid))
  }
  const silent = edit(q, { type: 'change', id, patch: { muted: true } })
  assert.throws(() => edit(silent, fixed), /음소거/)
  const listen = edit(locked, { type: 'cameraAudio', id, cameras: [1], listen: 1 })
  assert.ok(listen.clips.slice(0, 4).every((x) => x.muted && !x.pinnedMic))
  assert.deepEqual(mics(listen), ['a'])
})
