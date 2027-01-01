import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit, validate } from '../src/model.ts'
import { parseCommands } from '../src/quick.ts'
import { interchange, importCuts } from '../src/interchange.ts'
const asset = { kind: 'video', id: 'a', name: 'A.mp4', hasSound: true, frames: 300 }
const source = { ...clip(asset, 7), len: 150, offset: 30, gain: -7, fadeIn: { a: 30, b: 60 } }
const p = { ...blank(), assets: [asset], clips: [source] }
const detach = { type: 'detachAudio', id: source.id }
test('separate audio is independent and retains source timing, speed ramps, gain and fades', () => {
  const speed = edit(p, { type: 'speed', id: source.id, from: 200, to: 100, reverse: true })
  const q = edit(speed, detach)
  const [v, a] = q.clips
  assert.equal(v.muted, true)
  assert.equal(a.lane, 'A1')
  assert.equal(a.muted, false)
  assert.notEqual(a.id, v.id)
  for (const k of ['asset', 'start', 'len', 'offset', 'clock', 'fadeIn', 'gain']) assert.deepEqual(a[k], v[k])
  assert.equal(speed.clips[0].muted, false)
  assert.throws(() => edit(q, detach), /음소거/)
  assert.throws(() => edit(q, { type: 'change', id: a.id, patch: { lane: 'V1' } }), /종류/)
  assert.throws(() => edit(q, { type: 'hold', id: a.id, frame: a.start, frames: 30 }), /영상/)
  assert.throws(() => edit(p, { ...detach, lane: 'A7' }), /트랙/)
  assert.throws(() => edit({ ...p, assets: [{ ...asset, hasSound: false }] }, detach), /소리가/)
  assert.throws(() => edit({ ...p, locks: { V1: true } }, detach), /잠겨/)
  const moved = edit(q, { type: 'change', id: a.id, patch: { start: 0 } })
  assert.equal(moved.clips[0].start, 7)
})
test('auto routing respects occupied or locked tracks and copies the mix without changing music', () => {
  const mixed = edit(p, { type: 'mixer', bus: 'V1', patch: { balance: 27, gain: -4, solo: true } })
  const q = parseCommands(mixed, source.id, 7, '오디오 분리').project
  assert.equal(q.clips[1].lane, 'A2')
  assert.deepEqual(q.mixer.A2, mixed.mixer.V1)
  assert.equal(q.mixer.A1, undefined)
  const busy = edit(p, { type: 'add', clip: clip(asset, 0, 'A1') })
  assert.equal(edit(busy, detach).clips.at(-1).lane, 'A2')
  assert.equal(edit({ ...p, locks: { A1: true } }, detach).clips.at(-1).lane, 'A2')
  assert.throws(() => edit(busy, { ...detach, lane: 'A1' }), /빈 구간/)
  assert.equal(parseCommands(mixed, source.id, 7, '오디오 분리 A1').project.clips.at(-1).lane, 'A1')
})
test('OTIO retains one independent audio stream with its own timing after video replacement', () => {
  const b = { ...asset, id: 'b', name: 'B.mp4' }
  const q = edit(
    validate({ ...p, assets: [asset, b], clips: [{ ...source, visual: { id: 'b', delta: 5 } }] }),
    detach,
  )
  const restored = importCuts(interchange(q, 'otio'), 'otio', q)
  assert.deepEqual(
    restored.clips.map((c) => [c.asset, c.lane, c.offset, c.muted]),
    [
      ['b', 'V1', 35, true],
      ['a', 'A1', 30, false],
    ],
  )
})

test('sync uses virtual source offsets even with an asymmetric trim and leaves other clips in place', () => {
  const q = edit(p, detach)
  const [v, a] = q.clips
  const slipped = edit(q, {
    type: 'change',
    id: a.id,
    patch: { offset: a.offset + 9, len: a.len - 9, start: 42 },
  })
  const r = parseCommands(slipped, a.id, 20, '오디오 싱크 맞추기').project
  assert.equal(r.clips[0], v)
  assert.equal(r.clips[1].start, 16)
  assert.equal(r.clips[1].offset, 39)
  assert.throws(() => parseCommands(r, a.id, 20, '오디오 합치기'), /시작과 끝/)
  const obstacle = { ...clip(asset, 0, 'A1'), len: 30 }
  const blocked = edit(slipped, { type: 'add', clip: obstacle })
  assert.throws(() => parseCommands(blocked, v.id, 20, '오디오 동기화'), /다른 오디오/)
  const early = edit(q, { type: 'change', id: a.id, patch: { offset: 0 } })
  assert.throws(() => parseCommands(early, v.id, 20, '오디오 동기화'), /시퀀스 시작/)
})
test('link and merge preserve a reversed time ramp with edited audio gain, keyframes and fades', () => {
  const q = edit(edit(p, { type: 'speed', id: source.id, from: 100, to: 200, reverse: true }), detach)
  const [v, a] = q.clips
  const speed = edit(q, { type: 'speed', id: a.id, from: 100, to: 200, reverse: true, preservePitch: true })
  const mix = edit(speed, {
    type: 'change',
    id: a.id,
    patch: { gain: 3, fadeOut: { a: 80, b: 100 }, volume: [{ frame: 4, db: -7 }] },
  })
  const linked = parseCommands(mix, a.id, 20, '영상과 오디오 연결').project
  assert.ok(linked.clips[0].group)
  assert.equal(linked.clips[1].group, linked.clips[0].group)
  const merged = parseCommands(linked, v.id, 20, '오디오 다시 합치기', [a.id, v.id]).project
  const [result] = merged.clips
  assert.equal(merged.clips.length, 1)
  assert.equal(result.id, v.id)
  assert.equal(result.group, undefined)
  assert.equal(result.muted, false)
  assert.equal(result.gain, 3)
  assert.equal(result.clock.preservePitch, true)
  assert.deepEqual(result.volume, [{ frame: 4, db: -7 }])
  assert.deepEqual(result.fadeOut, { a: 80, b: 100 })
  assert.equal(q.clips.length, 2)
})
test('merge refuses mismatched source, changed rate, locked track and unconfirmed or ambiguous partners', () => {
  const q = edit(p, detach)
  const [v, a] = q.clips
  const op = { type: 'pairAudio', id: v.id, audioId: a.id, mode: 'merge' }
  assert.throws(() => edit(edit(q, { type: 'lock', lane: 'V1' }), op), /잠금/)
  assert.throws(() => edit(edit(q, { type: 'speed', id: a.id, from: 75 }), op), /원본/)
  assert.throws(() => edit(edit(q, { type: 'mixer', bus: 'A1', patch: { gain: -5 } }), op), /믹서/)
  assert.throws(() => edit(edit(q, { type: 'change', id: v.id, patch: { muted: false } }), op), /원본/)
  assert.throws(() => edit(q, { ...op, id: a.id, audioId: v.id }), /원본/)
  const extra = { ...a, id: crypto.randomUUID(), start: 200 }
  const multiple = edit(q, { type: 'add', clip: extra })
  assert.throws(() => parseCommands(multiple, v.id, 0, '오디오 연결'), /한 쌍/)
  const joined = edit(multiple, op)
  assert.deepEqual(
    joined.clips.map((c) => c.id),
    [v.id, extra.id],
  )
  const other = { ...asset, id: 'other' }
  assert.throws(
    () => edit({ ...q, assets: [asset, other], clips: [v, { ...a, asset: 'other' }] }, op),
    /원본/,
  )
})
