import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit } from '../src/model.ts'
import { recordingPair, recordingPlacement } from '../src/recording.ts'
import { plan } from '../src/commands.ts'
const p = blank()
p.assets = ['video', 'audio'].map((kind) => ({ kind, id: kind, frames: 600, hasSound: true }))
const video = { ...clip(p.assets[0], 80), offset: 40, len: 230 }
const audio = { ...clip(p.assets[1], 10), offset: 5, len: 400 }
p.clips = [video, audio]
const op = { type: 'syncRecording', id: video.id, audioId: audio.id, delta: 60 }
test('external sync keeps source time while trimming before zero, fitting and linking', () => {
  assert.equal(recordingPair(p, p.clips).guess, 35)
  const a = recordingPlacement(p, op)
  assert.deepEqual([a.raw, a.start, a.offset, a.len], [-15, 0, 20, 385])
  const q = plan(p, [{ ...op, link: true, fit: true, muteCamera: true }]).project
  assert.equal(q.clips[0].muted, true)
  assert.ok(q.clips[0].group)
  assert.equal(q.clips[0].group, q.clips[1].group)
  assert.deepEqual([q.clips[1].start, q.clips[1].offset, q.clips[1].len], [80, 100, 230])
  assert.equal(p.clips[0].muted, false)
})
test('external sync rejects missing coverage, collisions, locks, and unrelated group edits', () => {
  assert.throws(() => edit(p, { ...op, delta: -80, muteCamera: true }), /전체/)
  assert.throws(() => edit({ ...p, locks: { A1: true } }, op), /잠금/)
  assert.throws(() => edit({ ...p, clips: [video, { ...audio, group: 'first' }] }, op), /그룹/)
  assert.throws(() => edit({ ...p, clips: [video, audio, { ...clip(p.assets[1], 0), len: 8 }] }, op), /위치/)
  assert.throws(() => edit({ ...p, muted: { A1: true } }, { ...op, muteCamera: true }), /전체/)
})
