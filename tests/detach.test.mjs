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
