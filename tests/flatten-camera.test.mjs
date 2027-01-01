import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit, validate } from '../src/model.ts'
import { cameraRun } from '../src/multicam.ts'
import { pictureTime } from '../src/retime.ts'
import { pose } from '../src/motion.ts'
import { parseCommands } from '../src/quick.ts'
import { plan } from '../src/commands.ts'
const p = blank()
p.assets = ['a', 'b', 'c'].map((id) => ({
  id,
  name: id + '.mp4',
  kind: 'video',
  frames: 400,
  hasSound: id !== 'c',
}))
const start = {
  ...clip(p.assets[0], 15),
  offset: 30,
  len: 240,
  temperature: 19,
  exposure: 0.3,
  motion: [0, 80, 170, 260].map((frame, i) => ({
    frame,
    x: i * 10,
    y: 0,
    scale: 100 + i,
    angle: 0,
    opacity: 95,
    curve: 'smooth',
  })),
  gain: -4,
  volume: [
    { frame: 45, db: -5 },
    { frame: 240, db: -2 },
  ],
  fadeIn: { a: 20, b: 55 },
  fadeOut: { a: 210, b: 270 },
}
p.clips = [start]
const angles = [
  { id: 'a', delta: 0 },
  { id: 'b', delta: -65 },
  { id: 'c', delta: 18 },
]
const cuts = [15, 55, 100, 178].map((frame, i) => ({ frame, camera: [1, 2, 3, 1][i] }))
const sequence = { type: 'multicam', id: start.id, angles, cuts }
const q = edit(p, sequence)
const id = q.clips[1].id
const op = { type: 'flattenCamera', id }
test('flatten active angles exactly at every whole and half frame, preserving sound, trim, color and motion', () => {
  const { project, changes } = plan(q, [op])
  assert.match(changes[0], /4개 일반 컷.*기준 음향 → A1/)
  const result = validate(JSON.parse(JSON.stringify(project)))
  const [a, b, c, d, sound] = result.clips
  assert.equal(result.clips.length, 5)
  assert.deepEqual([a.asset, b.asset, c.asset, d.asset], ['a', 'b', 'c', 'a'])
  assert.equal(b.offset, 5)
  assert.equal(b.motion[0].frame, -65)
  assert.deepEqual(cameraRun(q, q.clips[2]).cuts, cuts)
  for (const [i, prev] of q.clips.entries()) {
    const next = result.clips[i]
    assert.ok(!next.visual && !next.rig && next.muted && !next.volume && !next.fadeIn && !next.fadeOut)
    for (const field of ['id', 'start', 'len', 'temperature', 'exposure', 'exit'])
      assert.equal(prev[field], next[field])
    for (let f = 0; f < prev.len; f += 0.5) {
      assert.equal(pictureTime(prev, prev.offset + f, 0.5), pictureTime(next, next.offset + f, 0.5))
      const old = pose(prev, prev.start + f, 0.5)
      assert.deepEqual(
        { ...old, frame: old.frame + (next.offset - prev.offset) },
        pose(next, prev.start + f, 0.5),
      )
    }
  }
  for (const key of ['asset', 'start', 'offset', 'len', 'volume', 'fadeIn', 'fadeOut', 'gain', 'muted'])
    assert.deepEqual(sound[key], start[key])
  assert.equal(sound.lane, 'A1')
  const resized = edit(result, { type: 'fitDuration', id, frames: 35 })
  assert.equal(resized.clips[1].len, 35)
})
test('keep a single shot independent, skip muted sound, duplicate mixer settings into an available new bus', () => {
  const r = parseCommands(q, id, 70, '멀티캠 현재 컷 확정').project
  assert.deepEqual(
    r.clips.map((x) => !!x.rig),
    [true, false, true, true, false],
  )
  assert.equal(r.clips.at(-1).len, 45)
  assert.equal(r.clips.at(-1).offset, 70)
  const partial = edit({ ...q, clips: q.clips.map((x, i) => (i === 2 ? { ...x, exposure: 0.6 } : x)) }, op)
  assert.deepEqual(
    partial.clips.map((x) => !!x.rig),
    [false, false, true, true, false],
  )
  const muted = edit({ ...q, clips: q.clips.map((x) => ({ ...x, muted: true })) }, op)
  assert.equal(muted.clips.length, 4)
  assert.ok(muted.clips.every((x) => x.muted))
  const v1 = { mute: false, gain: -9, solo: true, balance: 13 }
  const mixed = edit({ ...q, mixer: { V1: v1 } }, op)
  const lane = mixed.clips.at(-1).lane
  assert.notEqual(lane, 'A1')
  assert.deepEqual(mixed.mixer[lane], v1)
  const silent = edit(
    {
      ...q,
      assets: q.assets.map((x) => ({ ...x, hasSound: false })),
      clips: q.clips.map((x) => ({ ...x, volume: undefined })),
    },
    op,
  )
  assert.equal(silent.clips.length, 4)
})
test('reject locked tracks, exhausted tracks and unknown scopes without partial edits', () => {
  const drift = edit(p, {
    ...sequence,
    angles: [angles[0], { ...angles[1], drift: { a: 0, b: 299, change: 5 } }, angles[2]],
  })
  assert.ok(edit(drift, { ...op, id: start.id }).clips[1].clock.snapFrames)
  assert.equal(edit(drift, { ...op, id: start.id, scope: 'shot' }).clips[0].rig, undefined)
  assert.throws(() => edit({ ...q, locks: { V1: true } }, op), /잠겨/)
  const audio = Array.from({ length: 8 }, (_, i) => 'A' + (i + 1))
  const full = {
    ...q,
    tracks: { order: ['V1', ...audio], names: {} },
    locks: Object.fromEntries(audio.map((a) => [a, true])),
  }
  assert.throws(() => edit(full, op), /빈 오디오/)
  assert.throws(() => edit(q, { ...op, scope: 'all' }), /범위/)
  assert.throws(() => edit(p, { ...op, id: start.id }), /멀티캠/)
  assert.equal(q.clips.length, 4)
  assert.ok(q.clips.every((x) => x.rig))
})

test('preserve calibrated source frames at subframes, through cuts, motion and re-opening', () => {
  for (const change of [-113, -47, -6, -3, -1, 1, 3, 6, 47, 113]) {
    const angle = { id: 'b', delta: -11, drift: { a: 30, b: 270, change } }
    const before = edit(p, { ...sequence, angles: [angles[0], angle, angles[2]] })
    const op = { type: 'flattenCamera', id: start.id }
    const { project, changes } = plan(before, [op])
    assert.match(changes[0], /싱크 보정 1대 유지/)
    const result = validate(JSON.parse(JSON.stringify(project)))
    const x = before.clips[1],
      y = result.clips[1]
    assert.ok(y.clock.snapFrames && !y.visual && !y.rig && y.asset === 'b')
    for (let n = 0; n < y.len * 8; n++) {
      const f = n / 8
      assert.equal(pictureTime(y, y.offset + f, 0.5), pictureTime(x, x.offset + f, 0.5))
      const old = pose(x, x.start + f, 0.5)
      assert.deepEqual({ ...old, frame: old.frame + (y.offset - x.offset) }, pose(y, x.start + f, 0.5))
    }
    const cut = edit(result, { type: 'split', id: y.id, frame: y.start + 13 })
    const right = cut.clips.find((c) => c.start === y.start + 13)
    assert.equal(pictureTime(right, right.offset + 0.5), pictureTime(x, x.offset + 13.5))
    const speed = edit(result, { type: 'speed', id: y.id, from: 200 })
    assert.ok(!speed.clips[1].clock.snapFrames)
    for (const field of [{ snapFrames: 'yes' }, { from: 125 }, { reverse: true }, { lo: y.clock.lo + 0.1 }]) {
      const bad = structuredClone(result)
      Object.assign(bad.clips[1].clock, field)
      assert.throws(() => validate(bad))
    }
  }
})
