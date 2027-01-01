import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit, validate, rippleTrim, samePlayback } from '../src/model.ts'
import { interchange, importCuts } from '../src/interchange.ts'
import { plan, operation } from '../src/commands.ts'
import { parseCommands } from '../src/quick.ts'
const v = { kind: 'video', name: 'v', id: 'v', frames: 200, hasSound: true }
const a = { ...v, kind: 'audio', name: 'a', id: 'a' }
const music = clip(a, 0)
const text = { ...clip(undefined, 60), text: '자막', len: 90 }
const p = validate({ ...blank(), assets: [v, a], clips: [clip(v, 0), music, text], markers: [30, 70, 180] })
const set = (q, lane, mode, on) => edit(q, { type: 'sync', lane, mode, on })
const span = { type: 'ripple', a: 40, b: 100 }
const insert = { type: 'place', mode: 'insert', clip: { ...clip(v, 100), len: 30 } }
const cuts = (q, lane) => q.clips.filter((c) => c.lane === lane).map((c) => [c.start, c.len, c.offset])

test('sync follows insert across sound and title edges, leaves overwrite and locked tracks alone', () => {
  const q = set(set(p, 'A1', 'insert', true), 'T1', 'insert', true)
  assert.ok(samePlayback(p, q))
  assert.deepEqual(cuts(edit(p, insert), 'A1'), [[0, 200, 0]])
  const after = edit(q, insert)
  assert.deepEqual(cuts(after, 'A1'), [
    [0, 100, 0],
    [130, 100, 100],
  ])
  assert.deepEqual(cuts(after, 'T1'), [
    [60, 40, 0],
    [130, 50, 40],
  ])
  assert.equal(after.markers, p.markers)
  assert.deepEqual(cuts(edit(q, { ...insert, mode: 'overwrite' }), 'A1'), [[0, 200, 0]])
  const locked = edit(q, { type: 'lock', lane: 'T1' })
  assert.deepEqual(cuts(edit(locked, insert), 'T1'), [[60, 90, 0]])
  assert.throws(() => set(locked, 'T1', 'ripple', false), /잠겨/)
  assert.throws(() => edit(locked, { ...span, primary: 'T1' }), /잠겨/)
})
test('direct trim and explicit range override ripple exclusions, whole ripple shifts sequence markers', () => {
  const q = parseCommands(p, '', 0, 'A1 리플 동기화 끄기\nT1 삽입 동기화 켜기').project
  const result = plan(q, [span])
  assert.doesNotMatch(result.changes[0], /A1/)
  assert.equal(
    result.project.clips.find((c) => c.lane === 'A1'),
    music,
  )
  assert.deepEqual(result.project.markers, [30, 120])
  assert.deepEqual(cuts(edit(q, rippleTrim(q, music, 110, 'right')), 'A1'), [[0, 110, 0]])
  const explicit = edit(q, { ...span, lanes: ['A1'] })
  assert.equal(explicit.markers, p.markers)
  assert.deepEqual(cuts(explicit, 'A1'), [
    [0, 40, 0],
    [40, 100, 100],
  ])
  assert.throws(() => edit(q, { ...span, primary: 'A1', lanes: ['V1'] }))
  assert.throws(() => edit(q, { ...span, primary: 'A3' }))
  assert.throws(() => edit(set(set(q, 'T1', 'ripple', false), 'V1', 'ripple', false), span), /찾지/)
})
test('sync flags round-trip with track metadata, validate before use and reset on track recreation', () => {
  const add = { type: 'track', lane: 'V3', action: 'add' }
  const q = set(edit(p, add), 'V3', 'insert', true)
  const r = importCuts(interchange(q, 'otio'), 'otio', p)
  assert.deepEqual(r.tracks.sync, q.tracks.sync)
  const clean = edit(edit(q, { ...add, action: 'remove' }), add)
  assert.equal(clean.tracks.sync?.V3, undefined)
  assert.equal(q.tracks.sync.V3.insert, true)
  assert.throws(() => set(p, 'A4', 'ripple', true))
  for (const sync of [
    null,
    [],
    { V1: null },
    { T1: { insert: false } },
    { A1: { ripple: true, insert: 1 } },
    { A3: { ripple: true, insert: false } },
  ]) {
    assert.throws(() => validate({ ...q, tracks: { ...q.tracks, sync } }), /동기화/)
  }
  assert.throws(() => operation.parse({ type: 'sync', lane: 'V1', mode: 'lift', on: true }))
})
