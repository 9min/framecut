import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit, validate } from '../src/model.ts'
import { layout, nextLane } from '../src/tracks.ts'
import { interchange, importCuts } from '../src/interchange.ts'
import { plan } from '../src/commands.ts'
import { parseCommands } from '../src/quick.ts'
const v = { kind: 'video', name: 'scene.mp4', id: 'v', frames: 200, hasSound: true }
const a = { ...v, kind: 'audio', name: 'voice.wav', id: 'a' }
const p = { ...blank(), assets: [v, a], clips: [clip(v, 0), clip(a, 0)] }
const change = (q, lane, action = 'add', name) => edit(q, { type: 'track', lane, action, name })
test('legacy track order, space limits and valid lane transitions', () => {
  const old = edit(p, { type: 'add', clip: clip(v, 0, 'V2') })
  assert.deepEqual(layout(old).order, ['V2', 'V1', 'A1'])
  let q = old
  for (let i = 2; i <= 8; i++) {
    if (i > 2) q = change(q, 'V' + i)
    q = change(q, 'A' + i)
  }
  assert.equal(nextLane(q, 'video'), undefined)
  assert.equal(nextLane(q, 'audio'), undefined)
  assert.throws(() => change(q, 'V1', 'down'), /같은 종류/)
  assert.throws(() => change(q, 'V2', 'remove'), /빈 트랙/)
  assert.throws(() => change(q, 'A1', 'remove'), /기본/)
  assert.throws(() => change(q, 'A8', 'rename', 'x'.repeat(33)), /이름/)
  assert.throws(() => validate({ ...q, tracks: { order: ['A1', 'V1'], names: {} } }), /순서/)
  const locked = edit(q, { type: 'lock', lane: 'V8' })
  assert.throws(() => change(locked, 'V7', 'up'), /잠겨/)
  assert.throws(() => plan(locked, [{ type: 'change', id: q.clips[0].id, patch: { lane: 'V8' } }]), /잠겨/)
  assert.equal(q.tracks.order.length, 16)
  assert.equal(old.tracks, undefined)
})
test('Korean commands keep stable mix settings on reorder and clean removed channels', () => {
  const q = parseCommands(
    p,
    p.clips[0].id,
    0,
    '영상 트랙 추가 로고\n영상 트랙 추가\nV3 이름 인서트\nV3로 이동\nV3 게인 -6dB\nV3 아래로\n오디오 트랙 추가 효과\nA2 솔로 켜기',
  ).project
  assert.equal(q.clips[0].lane, 'V3')
  assert.deepEqual(q.tracks.order, ['V2', 'V3', 'V1', 'A1', 'A2'])
  assert.equal(q.tracks.names.V3, '인서트')
  assert.equal(q.mixer.V3.gain, -6)
  assert.equal(q.mixer.A2.solo, true)
  const z = change(q, 'A2', 'remove')
  assert.equal(z.mixer.A2, undefined)
  assert.equal(z.tracks.names.A2, undefined)
  assert.equal(nextLane(z, 'audio'), 'A2')
})
test('OTIO roundtrip keeps non-consecutive lanes, empty rows, labels and bottom-up stacking', () => {
  let q = change(change(change(p, 'V6', 'add', '로고'), 'V3'), 'A4')
  q = edit(q, { type: 'add', clip: clip(a, 3, 'A4') })
  q = edit(q, { type: 'add', clip: clip(v, 10, 'V6') })
  q = change(q, 'V6', 'down')
  const text = interchange(q, 'otio'),
    out = JSON.parse(text)
  assert.deepEqual(
    out.tracks.children.map((t) => t.name),
    ['V6', 'V1', 'V6 sound', 'V1 sound', 'A1', 'A4'],
  )
  const restored = importCuts(text, 'otio', p)
  assert.deepEqual(restored.tracks, q.tracks)
  assert.equal(restored.clips.find((c) => c.lane === 'A4').start, 3)
  delete out.metadata.Framecut.tracks
  assert.deepEqual(importCuts(JSON.stringify(out), 'otio', p).tracks.order, ['V1', 'V6', 'A1', 'A4'])
})

test('vertical nudge moves the whole group in display order or leaves every member in place', () => {
  let q = change(change(change(p, 'V2'), 'A2'), 'A2', 'up')
  const ids = q.clips.map((c) => c.id)
  q = edit(q, { type: 'group', ids })
  const result = parseCommands(q, ids[0], 0, '위 트랙으로 이동').project
  assert.deepEqual(
    result.clips.map((c) => [c.lane, c.start]),
    [
      ['V2', 0],
      ['A2', 0],
    ],
  )
  const operation = { type: 'move', delta: 0, rows: -1, ids: [ids[0]] }
  assert.throws(() => plan({ ...q, locks: { A2: true } }, [operation]), /잠겨/)
  const occupied = edit(q, { type: 'add', clip: clip(v, 0, 'V2') })
  assert.throws(() => plan(occupied, [operation]), /겹칩니다/)
  assert.deepEqual(
    q.clips.map((c) => c.lane),
    ['V1', 'A1'],
  )
  assert.throws(() => plan(result, [operation]), /트랙/)
})
