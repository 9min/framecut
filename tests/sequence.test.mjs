import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit, validate, duration } from '../src/model.ts'
import { definitions, mediaIds, rootProject } from '../src/sequences.ts'
import { plan, summarize } from '../src/commands.ts'
import { parseCommands } from '../src/quick.ts'
import { audioPlan } from '../src/audio-plan.ts'
import { flat } from '../src/mixer.ts'
const p = blank()
p.assets = ['A', 'B'].map((id) => ({ id, kind: 'video', frames: 300, hasSound: true }))
const a = { ...clip(p.assets[0], 30), offset: 10, len: 85 },
  b = { ...clip(p.assets[1], 115), len: 33 }
p.clips = [a, b]
const nest = { type: 'nest', ids: [a.id, b.id], name: 'Intro' }
const q = plan(p, [nest]).project
const entry = q.clips[0]
const seq = entry.sequence
const open = { type: 'openSequence', id: entry.id }
test('linked edits, parent duration, second generation and master source lookup', () => {
  assert.equal(q.clips.length, 1)
  assert.deepEqual([entry.start, entry.len], [30, 118])
  assert.deepEqual([...mediaIds(q)], ['A', 'B'])
  assert.equal(summarize(q).sequences[0].frames, 118)
  assert.equal(parseCommands(p, a.id, 30, '시퀀스 중첩 Intro', [a.id, b.id]).project.clips[0].text, 'Intro')
  const both = edit(q, { type: 'placeSequence', sequence: seq, lane: 'V1', frame: 161 })
  const sub = edit(both, open)
  assert.deepEqual(
    sub.clips.map((x) => x.start),
    [0, 85],
  )
  const changed = edit(sub, { type: 'change', id: b.id, patch: { gain: -12 } })
  assert.equal(definitions(changed)[0].clips[1].gain, -12)
  assert.deepEqual(rootProject(changed), edit(changed, { type: 'closeSequence' }))
  const parent = edit(changed, { type: 'closeSequence' })
  const second = edit(parent, { type: 'openSequence', id: parent.clips[1].id })
  assert.equal(second.clips[1].gain, -12)
  const deep = edit(changed, { ...nest, name: 'Inner' })
  const inner = edit(deep, { type: 'openSequence', id: deep.clips[0].id })
  const top = rootProject(edit(inner, { type: 'change', id: b.id, patch: { len: 50 } }))
  assert.equal(top.sequences[1].frames, 135)
  assert.equal(duration(top), 279)
  assert.equal(audioPlan(top, 0, 279).count, 4)
  const shortened = rootProject(edit(inner, { type: 'remove', id: b.id }))
  assert.equal(duration(shortened), 279)
  assert.equal(audioPlan(shortened, 0, 279).count, 2)
})
test('nested audio projects offsets and gains through a trim with one master', () => {
  const doc = { ...p, mixer: { master: { ...flat, gain: -3 }, V1: { ...flat, gain: -4, balance: 35 } } }
  const grouped = edit(doc, nest)
  const c = grouped.clips[0]
  assert.equal(c.lane, 'V2')
  const trimmed = edit(grouped, {
    type: 'change',
    id: c.id,
    patch: { start: 100, offset: 80, len: 15, gain: 2 },
  })
  const audio = audioPlan(trimmed, 0, 170).block(0, 170)
  assert.deepEqual(
    audio.map((x) => [x.clip.start, x.clip.offset, x.clip.len]),
    [
      [100, 90, 5],
      [105, 0, 10],
    ],
  )
  const expected = 10 ** (-5 / 20)
  assert.ok(Math.abs(audio[0].gain[1] - expected) < 1e-8)
  assert.ok(Math.abs(audio[0].gain[0] - expected * 0.65) < 1e-8)
  assert.equal(audioPlan({ ...trimmed, muted: { V2: true } }, 0, 170).count, 0)
  assert.equal(
    audioPlan({ ...trimmed, sequences: [{ ...trimmed.sequences[0], muted: { V1: true } }] }, 0, 170).count,
    0,
  )
})
test('reject cyclic source graphs, locked tracks and cuts crossing an active transition', () => {
  assert.throws(() => edit({ ...p, locks: { V1: true } }, nest), /잠금/)
  assert.throws(
    () => edit(edit(p, { type: 'transition', id: a.id, kind: 'dissolve' }), { ...nest, ids: [a.id] }),
    /전환/,
  )
  assert.throws(
    () => validate({ ...q, sequences: [{ ...q.sequences[0], clips: [{ ...entry, start: 0 }] }] }),
    /순환/,
  )
  assert.throws(
    () => edit(edit(q, open), { type: 'placeSequence', sequence: seq, frame: 118, lane: 'V1' }),
    /순환/,
  )
  assert.throws(() => edit(q, { type: 'closeSequence' }))
  assert.throws(() => edit(q, { type: 'change', id: entry.id, patch: { len: 900 } }))
  assert.throws(() => validate({ ...q, sequences: [] }))
})

test('independent placement duplicates each descendant once and remaps groups and transition endpoints', () => {
  const linked = edit(edit(p, { type: 'transition', id: a.id, kind: 'dissolve', frames: 8 }), {
    type: 'group',
    ids: [a.id, b.id],
  })
  let x = edit(linked, nest)
  x = edit(x, { type: 'placeSequence', sequence: x.sequences[0].id, lane: 'V1', frame: 148 })
  x = edit(x, { type: 'nest', ids: x.clips.map((c) => c.id), name: 'Master' })
  x = edit(x, { type: 'placeSequence', sequence: x.clips[0].sequence, lane: 'V1', frame: 266 })
  const id = x.clips[1].id
  x = edit(x, { type: 'change', id, patch: { offset: 12, len: 200, opacity: 75, gain: -3 } })
  const original = structuredClone(x)
  const y = parseCommands(x, id, 300, '시퀀스 독립 사본 다른 버전', [id]).project
  assert.deepEqual(x, original)
  assert.equal(y.sequences.length, 4)
  assert.deepEqual(y.clips[0], x.clips[0])
  const copy = y.sequences.find((c) => c.id === y.clips[1].sequence)
  assert.deepEqual(y.clips[1], { ...x.clips[1], sequence: copy.id, text: '다른 버전' })
  assert.notEqual(copy.id, x.clips[0].sequence)
  assert.equal(copy.clips[0].sequence, copy.clips[1].sequence)
  const leaf = y.sequences.find((c) => c.id === copy.clips[0].sequence)
  assert.notEqual(leaf.id, x.sequences[0].id)
  assert.notEqual(leaf.clips[0].id, a.id)
  assert.ok(leaf.clips[0].group)
  assert.equal(leaf.clips[0].group, leaf.clips[1].group)
  assert.notEqual(leaf.clips[0].group, linked.clips[0].group)
  assert.equal(leaf.clips[0].exit.target, leaf.clips[1].id)
  assert.deepEqual([...mediaIds(y)], ['A', 'B'])
  assert.equal(y.assets, x.assets)
  const op = { type: 'independentSequence', id }
  assert.throws(() => edit(x, { ...op, name: 'Master' }), /이름/)
  assert.throws(() => edit({ ...x, locks: { V1: true } }, op), /잠금/)
  assert.throws(() => edit(p, { ...op, id: a.id }), /중첩/)
  const z = edit(edit(x, op), op)
  assert.equal(z.sequences.length, 6)
  assert.equal(new Set(z.sequences.map((s) => s.name)).size, 6)
})
