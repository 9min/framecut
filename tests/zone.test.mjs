import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, duration, edit, validate } from '../src/model.ts'
import { operation, plan } from '../src/commands.ts'
import { parseCommands } from '../src/quick.ts'

const video = { kind: 'video', id: 'v', name: 'v', frames: 600, hasSound: true }
const sound = { ...video, kind: 'audio', id: 'a', name: 'a' }
const v = { ...clip(video, 0), len: 120, offset: 10 }
const next = { ...clip(video, 120), len: 60 }
const a = { ...clip(sound, 0), len: 180 }
const sub = { ...clip(undefined, 40), len: 10, text: '반가워요' }
const p = validate({
  ...blank(),
  assets: [video, sound],
  clips: [v, next, a, sub],
  markers: [20, 30, 51, 60, 121],
})
const span = { a: 30, b: 60 }
const laneCuts = (q, lane = 'V1') =>
  q.clips.filter((c) => c.lane === lane).map((c) => [c.start, c.len, c.offset])
test('lift preserves the post-roll source frame, next clip, audio and markers', () => {
  const q = edit(p, { type: 'lift', ...span, lanes: ['T1', 'V1'] })
  assert.deepEqual(laneCuts(q), [
    [0, 30, 10],
    [60, 60, 70],
    [120, 60, 0],
  ])
  assert.deepEqual(laneCuts(q, 'T1'), [])
  assert.equal(q.clips.at(-1), a)
  assert.equal(q.markers, p.markers)
  assert.equal(q.clips[0].id, v.id)
  assert.notEqual(q.clips[1].id, v.id)
  assert.equal(q.clips[2], next)
  assert.equal(duration(q), 180)
  assert.equal(v.len, 120)
})
test('targeted ripple keeps music and markers fixed, whole ripple follows the sequence', () => {
  const q = edit(p, { type: 'ripple', ...span, lanes: ['V1'] })
  assert.deepEqual(laneCuts(q), [
    [0, 30, 10],
    [30, 60, 70],
    [90, 60, 0],
  ])
  assert.deepEqual(laneCuts(q, 'A1'), [[0, 180, 0]])
  assert.equal(q.markers, p.markers)
  const all = edit(p, { type: 'ripple', ...span })
  assert.deepEqual(all.markers, [20, 30, 91])
  assert.equal(duration(all), 150)
  assert.equal(duration(q), 180)
})
test('target list errors and invalid ranges never turn into an all-track edit', () => {
  const locked = edit(p, { type: 'lock', lane: 'A1' })
  for (const lanes of [[], ['A1', 'V1'], ['V1', 'V1'], ['V2']])
    assert.throws(() => plan(locked, [{ type: 'lift', ...span, lanes }]))
  for (const [a, b] of [
    [30.2, 51],
    [8, 4],
    [0, 1000],
    [0, 0],
    [-1, 10],
  ])
    assert.throws(() => edit(p, { type: 'lift', a, b }))
  assert.throws(() => edit(p, { type: 'lift', a: 50, b: 60, lanes: ['T1'] }), /편집할 클립/)
  assert.deepEqual(laneCuts(edit(locked, { type: 'lift', ...span }), 'A1'), [[0, 180, 0]])
  const other = { type: 'lift', ...span, lanes: ['T2'] }
  assert.equal(operation.safeParse(other).success, true)
  assert.throws(() => plan(p, [other]), /T2 트랙이 없습니다/)
  assert.equal(operation.safeParse({ ...other, lanes: ['T9'] }).success, false)
})
test('Korean and tool edits use the same boundaries and lane selection', () => {
  const cut = parseCommands(p, '', 0, '1초부터 2초까지 v1 T1 들어내기')
  assert.deepEqual(
    laneCuts(cut.project),
    laneCuts(plan(p, [{ type: 'lift', ...span, lanes: ['T1', 'V1'] }]).project),
  )
  assert.match(cut.changes[0], /V1 · T1/)
  const pull = parseCommands(p, '', 0, '1~2 V1 리플 삭제')
  assert.equal(pull.project.markers, p.markers)
  assert.equal(laneCuts(pull.project)[1][0], 30)
  assert.throws(() => parseCommands(p, '', 0, '1~2 V9 리플 삭제'))
})
test('cutting on and across existing edit points preserves a valid adjacent transition', () => {
  const tr = edit(p, { type: 'transition', id: v.id, kind: 'dissolve', frames: 8 })
  const q = edit(tr, { type: 'lift', ...span, lanes: ['V1'] })
  assert.equal(q.clips[0].exit, undefined)
  assert.equal(q.clips[1].exit.target, next.id)
  const tail = edit(tr, { type: 'lift', a: 120, b: 150, lanes: ['V1'] })
  assert.equal(tail.clips[0].exit, undefined)
  assert.deepEqual(laneCuts(tail), [
    [0, 120, 10],
    [150, 30, 30],
  ])
  const crossing = edit(tr, { type: 'lift', a: 80, b: 130, lanes: ['V1'] })
  assert.deepEqual(laneCuts(crossing), [
    [0, 80, 10],
    [130, 50, 10],
  ])
})
