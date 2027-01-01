import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, duration, edit, validate } from '../src/model.ts'
import { sequenceView } from '../src/sequences.ts'
import { audioPlan } from '../src/audio-plan.ts'
import { plan } from '../src/commands.ts'
import { parseCommands } from '../src/quick.ts'

const p = blank()
p.assets = ['a', 'b'].map((id) => ({ id, kind: 'video', frames: 300, hasSound: true }))
p.clips = [
  { ...clip(p.assets[0], 0), offset: 12, len: 90 },
  { ...clip(p.assets[1], 90), offset: 9, len: 90 },
]
const source = edit(p, { type: 'nest', ids: p.clips.map((x) => x.id), name: '현장' })
const original = source.clips[0]
const action = {
  type: 'placeSequence',
  sequence: original.sequence,
  frame: 30,
  lane: 'V1',
  range: { a: 69, b: 102 },
}
const timeline = (p) =>
  p.clips
    .filter((c) => c.lane === 'V1')
    .map((c) => [c.start, c.offset, c.len])
    .sort((a, b) => a[0] - b[0])
test('ranged insert keeps source handles, nested sound and exact parent-frame mapping', () => {
  const inserted = edit(source, { ...action, mode: 'insert' })
  assert.equal(duration(inserted), 213)
  assert.deepEqual(timeline(inserted), [
    [0, 0, 30],
    [30, 69, 33],
    [63, 30, 150],
  ])
  const added = inserted.clips.find((x) => x.start === 30)
  const inside = edit(inserted, { type: 'openSequence', id: added.id })
  assert.equal(sequenceView(inserted, inside, 31).head, 70)
  assert.equal(sequenceView(inside, inserted, 101).head, 62)
  assert.deepEqual(
    audioPlan(inserted, 30, 63)
      .block(30, 63)
      .map((x) => [x.clip.asset, x.clip.offset, x.clip.start, x.clip.len]),
    [
      ['a', 81, 30, 21],
      ['b', 9, 51, 12],
    ],
  )
  assert.deepEqual(timeline(validate(JSON.parse(JSON.stringify(inserted)))), timeline(inserted))
})
test('overwrite changes just the selected track, insertion moves only enabled followers', () => {
  let q = {
    ...source,
    clips: [
      ...source.clips,
      { ...clip(p.assets[0], 2, 'A1'), len: 140 },
      { ...clip(undefined, 40, 'T1'), len: 70 },
    ],
  }
  q = edit(q, { type: 'sync', mode: 'insert', lane: 'A1', on: true })
  const overwrite = edit(q, { ...action, mode: 'overwrite' })
  assert.deepEqual(timeline(overwrite), [
    [0, 0, 30],
    [30, 69, 33],
    [63, 63, 117],
  ])
  assert.deepEqual(
    overwrite.clips.filter((x) => x.lane !== 'V1'),
    q.clips.slice(1),
  )
  const inserted = edit(q, { ...action, mode: 'insert' })
  assert.deepEqual(
    inserted.clips.filter((x) => x.lane === 'A1').map((c) => [c.start, c.len]),
    [
      [2, 28],
      [63, 112],
    ],
  )
  assert.equal(inserted.clips.find((x) => x.lane === 'T1').start, 40)
  const locked = edit({ ...q, locks: { A1: true } }, { ...action, mode: 'insert' })
  assert.deepEqual(
    locked.clips.find((c) => c.lane === 'A1'),
    q.clips[1],
  )
})
test('default full placement, one-frame sections, invalid bounds, lock and cycle protection', () => {
  assert.throws(() => edit(source, action))
  for (const range of [
    { a: -1, b: 1 },
    { a: 2, b: 2 },
    { a: 4, b: 181 },
    { a: 1.5, b: 3 },
  ])
    assert.throws(() => edit(source, { ...action, range, mode: 'insert' }))
  assert.throws(() => edit({ ...source, locks: { V1: true } }, { ...action, mode: 'insert' }))
  assert.throws(() => edit(source, { ...action, mode: 'ripple' }))
  const y = edit(source, { ...action, frame: 180, range: { a: 179, b: 180 } })
  assert.equal(y.clips.at(-1).len, 1)
  assert.equal(edit(source, { ...action, frame: 180, range: undefined }).clips.at(-1).len, 180)
  const x = edit(y, { type: 'openSequence', id: original.id })
  assert.throws(() => edit(x, { ...action, mode: 'overwrite' }), /순환/)
})
test('Korean and structured previews specify the range and overwrite destination', () => {
  const z = parseCommands(source, original.id, 30, '시퀀스 현장 2초부터 3초까지 V1에 덮어쓰기').project
  assert.deepEqual(timeline(z), [
    [0, 0, 30],
    [30, 60, 30],
    [60, 60, 120],
  ])
  assert.match(plan(source, [{ ...action, mode: 'insert' }]).changes[0], /현장.*원본.*삽입.*V1/)
})
