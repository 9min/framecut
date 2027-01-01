import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, demo, edit, validate } from '../src/model.ts'
import { captionTarget, layout, rows, textRows, nextText } from '../src/tracks.ts'
import { serializeCaptions, parseCaptions } from '../src/captions.ts'
import { plan } from '../src/commands.ts'
import { parseCommands } from '../src/quick.ts'

const a = { ...clip(undefined, 30), text: '인사', group: 'sub', len: 30 }
const p = validate({
  ...blank(),
  clips: [a, { ...clip(undefined, 90), text: '다시 만나요', len: 30, group: 'sub' }],
})
const op = { type: 'captionTrack', action: 'duplicate', lane: 'T1', name: 'English' }
const q = edit(p, op)
test('caption copies have independent identity and format, preserving source in its group', () => {
  assert.deepEqual(rows(layout(p)), ['T1', 'V1', 'A1'])
  assert.deepEqual(rows(layout(q)), ['T2', 'T1', 'V1', 'A1'])
  assert.equal(captionTarget(q), 'T2')
  assert.deepEqual(q.muted, { T1: true, T2: false })
  assert.equal(q.tracks.names.T2, 'English')
  const copy = q.clips.find((c) => c.lane === 'T2')
  assert.notEqual(copy.id, a.id)
  assert.equal(copy.group, undefined)
  assert.deepEqual({ ...copy, id: a.id, group: a.group }, { ...a, lane: 'T2' })
  const r = plan(q, [
    { type: 'change', id: copy.id, patch: { text: 'Hello' } },
    { type: 'captionStyle', id: copy.id, patch: { color: '#eebb00' }, all: true },
    { type: 'captionTrack', lane: 'T1', action: 'target' },
    { type: 'caption', lane: 'T2', text: 'Coda', a: 135, b: 150 },
  ]).project
  assert.equal(captionTarget(r), 'T1')
  assert.equal(r.muted.T1, true)
  assert.deepEqual(
    r.clips.filter((c) => c.lane === 'T1'),
    p.clips,
  )
  assert.deepEqual(
    r.clips.filter((c) => c.lane === 'T2').map((c) => c.style?.color),
    ['#eebb00', '#eebb00', undefined],
  )
  assert.equal(parseCaptions(serializeCaptions(r.clips, 'srt'))[0].text, '인사')
  assert.deepEqual(
    parseCaptions(serializeCaptions(r.clips, 'vtt', 'T2'), 'T3').map((c) => [c.lane, c.start, c.text]),
    [
      ['T3', 30, 'Hello'],
      ['T3', 90, '다시 만나요'],
      ['T3', 135, 'Coda'],
    ],
  )
})
test('subtitle rows honor track order, locks, ripple, primary targets, moves and clean removal', () => {
  const r = edit(q, { type: 'track', lane: 'T1', action: 'up' })
  assert.deepEqual(textRows(r.tracks), ['T1', 'T2'])
  const locked = edit(r, { type: 'lock', lane: 'T1' })
  assert.throws(() => edit(locked, { type: 'track', lane: 'T2', action: 'up' }), /잠겨/)
  assert.throws(() => edit(locked, { type: 'ripple', primary: 'T1', a: 0, b: 20 }), /잠겨/)
  assert.throws(() => edit(r, { type: 'track', lane: 'T2', action: 'remove' }), /클립/)
  const sync = edit(r, { type: 'sync', lane: 'T2', mode: 'ripple', on: false })
  const cut = edit(sync, { type: 'ripple', a: 0, b: 30 })
  assert.deepEqual(
    cut.clips.map((c) => c.start),
    [0, 60, 30, 90],
  )
  const move = edit(sync, { type: 'track', lane: 'T3', action: 'add' })
  const moved = edit(move, { type: 'move', ids: [a.id], delta: 0, rows: -1 })
  assert.equal(moved.clips.filter((c) => c.lane === 'T3').length, 2)
  assert.throws(() => edit(move, { type: 'change', id: a.id, patch: { lane: 'V1' } }), /종류/)
  const cleared = edit(sync, {
    type: 'discard',
    ids: sync.clips.filter((c) => c.lane === 'T2').map((c) => c.id),
  })
  const reset = edit(cleared, { type: 'track', lane: 'T2', action: 'remove' })
  assert.equal(captionTarget(reset), 'T1')
  assert.deepEqual(reset.tracks.sync, {})
  assert.deepEqual(reset.tracks.names, {})
  assert.equal(nextText(reset), 'T2')
})
test('Korean commands target named tracks and reject invalid subtitle layouts', () => {
  const q = parseCommands(
    p,
    '',
    0,
    'T1 이름 한국어\nT1 자막 복제 English\n자막 트랙 추가 일본어\n1초부터 2초까지 자막 こんにちは\nT2만 표시\nT3 자막 선택',
  ).project
  assert.equal(captionTarget(q), 'T3')
  assert.deepEqual(q.tracks.names, { T1: '한국어', T2: 'English', T3: '일본어' })
  assert.deepEqual(q.muted, { T1: true, T2: false, T3: true })
  assert.equal(q.clips.at(-1).lane, 'T3')
  for (const props of [
    { text: [] },
    { text: ['T2', 'T2', 'T1'] },
    { text: ['T1', 'V1'] },
    { target: 'T4' },
    { text: null },
  ]) {
    assert.throws(() => validate({ ...q, tracks: { ...q.tracks, ...props } }), /자막/)
  }
  assert.throws(() => plan(q, [{ type: 'caption', a: 0, b: 1, lane: 'T4', text: 'x' }]))
  assert.throws(() => edit(p, { ...op, lane: 'T3' }), /추가/)
  let full = q
  while (nextText(full)) full = edit(full, op)
  assert.equal(full.tracks.text.length, 8)
  assert.throws(() => edit(full, op), /여덟/)
})
test('nesting cannot silently invert the relative order of overlapping language tracks', () => {
  const p = edit(demo([]), op)
  const source = p.clips.filter((c) => c.lane === 'V1').map((c) => c.id)
  const text = p.clips.filter((c) => c.lane === 'T2').map((c) => c.id)
  assert.throws(() => edit(p, { type: 'nest', ids: [...source, ...text] }), /선택 범위/)
  const together = edit(p, { type: 'nest', ids: p.clips.map((c) => c.id) })
  assert.equal(together.sequences[0].muted.T1, true)
  assert.equal(together.sequences[0].tracks.target, 'T2')
})
