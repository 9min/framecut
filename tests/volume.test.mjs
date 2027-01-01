import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit, validate } from '../src/model.ts'
import { parseCommands } from '../src/quick.ts'
import { plan } from '../src/commands.ts'
import { volumeDb } from '../src/volume.ts'
import { fadeLevel } from '../src/fades.ts'
const v = { id: 'v', kind: 'video', frames: 600, hasSound: true }
const c = { ...clip(v, 30), offset: 60, len: 240 }
const p = { ...blank(), assets: [v], clips: [c] }
const volume = {
  type: 'volume',
  id: c.id,
  points: [
    { frame: 30, db: 0 },
    { frame: 90, db: -12 },
    { frame: 150, db: 0 },
  ],
}
test('volume points use sequence time, interpolate dB and survive edits and detach', () => {
  const q = parseCommands(
    p,
    c.id,
    30,
    '1초에 음량 키프레임 0dB\n3초에 음량 키 -12dB\n5초에 볼륨 키 0dB',
  ).project
  assert.deepEqual(q.clips[0].volume, plan(p, [volume]).project.clips[0].volume)
  assert.equal(volumeDb(q.clips[0].volume, 90), -6)
  const split = edit(q, { type: 'split', id: c.id, frame: 75 })
  assert.equal(volumeDb(split.clips[1].volume, split.clips[1].offset), -9)
  const detached = edit(q, { type: 'detachAudio', id: c.id })
  assert.deepEqual(detached.clips.at(-1).volume, q.clips[0].volume)
  const speed = edit(q, { type: 'speed', id: c.id, from: 200 }).clips[0]
  assert.equal(volumeDb(speed.volume, speed.offset + 30), -12)
  const fade = edit(q, { type: 'fade', id: c.id, side: 'in', frames: 60 }).clips[0]
  assert.ok(Math.abs(fadeLevel(fade, 90) - 0.5 * 10 ** (-6 / 20)) < 0.0001)
  const removed = edit(q, { ...volume, points: [{ frame: 90, db: null }] }).clips[0]
  assert.equal(volumeDb(removed.volume, 120), 0)
  assert.equal(edit(q, { ...volume, replace: true, points: [] }).clips[0].volume, undefined)
})
test('volume changes reject invalid offsets, locks, malformed backups and unsupported targets', () => {
  assert.throws(() => edit(p, { ...volume, points: [{ frame: 270, db: 0 }] }), /시간/)
  assert.throws(() => edit({ ...p, locks: { V1: true } }, volume), /잠겨/)
  assert.throws(() => edit({ ...p, assets: [{ ...v, hasSound: false }] }, volume), /음향/)
  assert.throws(
    () =>
      validate({
        ...p,
        clips: [
          {
            ...c,
            volume: [
              { frame: 20, db: 0 },
              { frame: 20, db: 1 },
            ],
          },
        ],
      }),
    /레벨/,
  )
  assert.throws(() => plan(p, [{ ...volume, points: [{ frame: 30, db: 13 }] }]))
})
test('volume-only paste remaps visible keys and preserves gain', () => {
  const other = { ...clip(v, 300), len: 120, gain: -3 }
  const q = edit({ ...p, clips: [c, other] }, volume)
  const pasted = edit(q, { type: 'pasteAttributes', fields: ['volume'], sourceId: c.id, ids: [other.id] })
  assert.equal(pasted.clips[1].gain, -3)
  assert.equal(volumeDb(pasted.clips[1].volume, 30), -12)
})
