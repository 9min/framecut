import assert from 'node:assert/strict'
import test from 'node:test'
import { blank, clip, edit, validate, stop } from '../src/model.ts'
import { cameraCrossfade } from '../src/camera-crossfade.ts'
import { crossfadeInfo } from '../src/crossfade.ts'
import { cameraRun } from '../src/multicam.ts'
import { audioPlan } from '../src/audio-plan.ts'
import { plan } from '../src/commands.ts'
import { parseCommands } from '../src/quick.ts'
import { neutralEQ } from '../src/equalizer.ts'

const p = blank()
p.assets = ['a', 'b', 'c', 'd'].map((id) => ({
  id,
  name: id + '.mp4',
  kind: 'video',
  frames: 420,
  hasSound: id !== 'd',
  info: { channels: 2 },
}))
const master = {
  ...clip(p.assets[0], 36),
  offset: 21,
  len: 240,
  gain: -2,
  audioChannels: 'right',
  eq: { ...neutralEQ, low: 4 },
  volume: [
    { frame: 21, db: -6 },
    { frame: 110, db: 6 },
  ],
  fadeIn: { a: 21, b: 29, curve: 'smooth' },
  fadeOut: { a: 246, b: 261 },
}
p.clips = [master]
const angles = [
  { id: 'a', delta: 0 },
  { id: 'b', delta: 3, drift: { a: 21, b: 260, change: 6 } },
  { id: 'c', delta: -39 },
  { id: 'd', delta: 0 },
]
const run = (frames) =>
  edit(p, {
    type: 'multicam',
    id: master.id,
    angles,
    cuts: frames.map(([frame, camera]) => ({ frame, camera })),
  })
const q = run([
  [36, 1],
  [76, 2],
  [136, 3],
  [196, 4],
  [220, 1],
])
const op = { type: 'cameraCrossfade', id: master.id, frames: 8 }
const m = edit(q, op)
test('keep multicam switches editable, coalesce matching fallback mics and preserve automation', () => {
  const y = validate(JSON.parse(JSON.stringify(m)))
  const parts = y.clips.slice(5)
  assert.deepEqual(
    parts.map((c) => [c.asset, c.start, stop(c), c.lane]),
    [
      ['a', 36, 80, 'A1'],
      ['b', 72, 140, 'A2'],
      ['c', 132, 200, 'A1'],
      ['a', 192, 276, 'A2'],
    ],
  )
  assert.equal(cameraRun(y, y.clips[2]).run.length, 5)
  assert.ok(y.clips.slice(0, 5).every((c) => c.muted && c.rig))
  assert.deepEqual(parts[0].fadeIn, master.fadeIn)
  assert.deepEqual(parts.at(-1).fadeOut, master.fadeOut)
  for (const [i, c] of parts.entries()) {
    assert.equal(c.gain, -2)
    assert.deepEqual(c.eq, master.eq)
    assert.equal(c.audioChannels, 'right')
    assert.equal(c.volume[0].frame - c.offset, master.start - c.start)
    if (i) assert.equal(crossfadeInfo(y, [parts[i - 1], c]).current, 'power')
  }
  assert.equal(parts[1].clock.from, 100 * (1 + 6 / 239))
  assert.ok(Math.abs(parts[1].clock.lo - (21 + 36 + 3 + (36 * 6) / 239)) < 1e-6)
  const nested = edit(y, { type: 'nest', ids: y.clips.map((c) => c.id) })
  const active = audioPlan(nested, 0, 330).block(0, 330)
  assert.deepEqual(active.map((x) => x.clip.asset).sort(), ['a', 'a', 'b', 'c'])
  assert.ok(!q.clips.some((c) => c.muted))
})
test('short shots limit handles. Never pile three microphones on one frame', () => {
  const short = run([
    [36, 1],
    [90, 2],
    [94, 3],
    [96, 1],
    [105, 3],
  ])
  const result = cameraCrossfade(short, { ...op, frames: 30, curve: 'linear' })
  validate(result.project)
  assert.ok(result.shortened > 0)
  for (let i = 1; i < result.sounds.length; i++) {
    const pair = crossfadeInfo(result.project, result.sounds.slice(i - 1, i + 1))
    assert.equal(pair.current, 'linear')
    assert.equal(pair.frames, result.lengths[i - 1])
    if (i > 1) assert.ok(stop(result.sounds[i - 2]) < result.sounds[i].start)
  }
  const one = run([
    [36, 1],
    [90, 2],
    [91, 3],
    [92, 1],
  ])
  assert.throws(() => edit(one, op), /겹칠/)
})
test('reuse matching mixer strips, reject locked, muted or overlapping sound and existing fades', () => {
  const mixer = { V1: { mute: false, solo: false, gain: -2, balance: -20 } }
  const remixed = edit({ ...q, mixer }, op)
  for (const c of remixed.clips.slice(5)) assert.deepEqual(remixed.mixer[c.lane], mixer.V1)
  assert.throws(() => edit({ ...q, locks: { V1: true } }, op), /잠금/)
  assert.throws(() => edit(m, op), /음소거/)
  assert.throws(() => edit({ ...q, clips: [...q.clips, clip(q.assets[1], 36, 'A1')] }, op), /이미/)
  assert.throws(
    () => edit({ ...q, clips: q.clips.map((c) => ({ ...c, fadeIn: { a: 21, b: 140 } })) }, op),
    /페이드/,
  )
  assert.throws(() => edit(q, { ...op, frames: 31 }), /길이/)
  assert.throws(() => edit(q, { ...op, curve: 'other' }), /곡선/)
  assert.throws(
    () =>
      edit(
        run([
          [36, 1],
          [76, 4],
        ]),
        op,
      ),
    /전환점/,
  )
})
test('Korean and tool previews identify independent tracks and the number of transitions', () => {
  assert.match(plan(q, [op]).changes[0], /교차 페이드 3곳.*1번 대체 1컷/)
  const y = parseCommands(q, master.id, 36, '멀티캠 마이크 교차 페이드 8프레임 S자').project
  assert.equal(y.clips.at(-1).fadeIn.curve, 'smooth')
  assert.equal(y.clips.at(-1).start, 192)
})
