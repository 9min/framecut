import assert from 'node:assert/strict'
import test from 'node:test'
import { blank, clip, edit, validate } from '../src/model.ts'
import { plan } from '../src/commands.ts'
import { parseCommands } from '../src/quick.ts'
import { audios } from '../src/tracks.ts'

const stereo = {
  kind: 'video',
  id: 'recording',
  name: 'Mics',
  frames: 300,
  hasSound: true,
  info: { channels: 2 },
}
const source = {
  ...clip(stereo, 20),
  offset: 30,
  len: 80,
  gain: -3,
  volume: [{ frame: 31, db: -4 }],
  fadeOut: { a: 100, b: 110, curve: 'smooth' },
}
const kit = validate({ ...blank(), assets: [stereo], clips: [source] })
const op = { type: 'splitStereo', id: source.id }
test('two microphone tracks preserve source times, envelopes, speed and mixer, leaving blocked tracks alone', () => {
  const timed = edit(kit, { type: 'speed', id: source.id, from: 50, preservePitch: true })
  const p = edit(timed, { type: 'mixer', bus: 'V1', patch: { gain: -6, balance: 25, solo: true } })
  const old = structuredClone(p)
  const result = plan(p, [op])
  const [v, l, r] = result.project.clips
  assert.ok(v.muted)
  assert.deepEqual(result.project.mixer.A2, p.mixer.V1)
  assert.deepEqual(result.project.mixer.A3, p.mixer.V1)
  assert.deepEqual([l.lane, r.lane], ['A2', 'A3'])
  for (const c of [l, r]) {
    for (const k of ['len', 'start', 'offset', 'clock', 'gain', 'volume', 'fadeIn', 'fadeOut', 'asset'])
      assert.deepEqual(c[k], v[k])
    assert.equal(c.muted, false)
  }
  assert.equal(l.audioChannels, 'left')
  assert.equal(r.audioChannels, 'right')
  assert.deepEqual(p, old)
  assert.throws(() => edit(result.project, op), /음소거/)
  assert.throws(() => edit(result.project, { ...op, id: l.id }), /원본/)
})
test('an audio-only source keeps its original left clip, skips locked and occupied lanes and allocates a right lane', () => {
  const media = { ...stereo, kind: 'audio' }
  const a = clip(media, 0, 'A1')
  const base = { ...blank(), assets: [media], clips: [a] }
  const p = edit(edit(base, { type: 'track', action: 'add', lane: 'A2' }), {
    type: 'track',
    action: 'add',
    lane: 'A3',
  })
  p.clips.push(clip(media, 30, 'A3'))
  p.locks.A2 = true
  const q = parseCommands(p, a.id, 15, '스테레오 분리').project
  const [l, other, r] = q.clips
  assert.equal(l.id, a.id)
  assert.equal(l.audioChannels, 'left')
  assert.equal(other.audioChannels, undefined)
  assert.equal(r.lane, 'A4')
  assert.equal(r.audioChannels, 'right')
  assert.equal(r.len, l.len)
})
test('reject missing channels, grouped audio, locks and unavailable pairs without partial writes', () => {
  for (const channels of [1, undefined])
    assert.throws(() => edit({ ...kit, assets: [{ ...stereo, info: { channels } }] }, op), /채널/)
  assert.throws(() => edit({ ...kit, locks: { V1: true } }, op), /잠겨/)
  assert.throws(() => edit({ ...kit, clips: [{ ...source, group: 'linked' }] }, op), /묶음/)
  let full = structuredClone(kit)
  for (const lane of audios.slice(1)) full = edit(full, { type: 'track', action: 'add', lane })
  for (const lane of audios.slice(1)) full.locks[lane] = true
  const before = structuredClone(full)
  assert.throws(() => edit(full, op), /빈 오디오/)
  assert.deepEqual(full, before)
})
