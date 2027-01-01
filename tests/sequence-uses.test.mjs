import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit, validate } from '../src/model.ts'
import { sequenceUses, sequenceUsagePage } from '../src/sequence-uses.ts'
import { describeView, viewRequest } from '../src/view-commands.ts'

const p = blank()
p.assets = [{ id: 'a', kind: 'video', name: 'a.mp4', frames: 500 }]
const base = { ...clip(p.assets[0], 0), len: 150 }
p.clips = [base]
const make = (p, name) => edit(p, { type: 'nest', name, ids: p.clips.map((c) => c.id) })
const inner = make(p, 'Interview')
const target = inner.clips[0].sequence
const outer = make(
  edit(inner, { type: 'change', id: inner.clips[0].id, patch: { offset: 20, len: 96 } }),
  'Episode',
)
const item = outer.clips[0]
const start = (i) => 10 + i * 80
const placements = Array.from({ length: 205 }, (_, i) => ({
  ...item,
  id: 'cut' + i,
  start: start(i),
  offset: 15,
  len: 50,
  disabled: i === 2,
}))
const q = validate({ ...outer, clips: placements })
test('all surviving placements are ordered and paged by local frame through both source offsets', () => {
  const { uses } = sequenceUses(q, target)
  assert.equal(uses.length, 205)
  assert.deepEqual(uses[0], {
    clipId: 'cut0',
    lane: 'V1',
    a: 10,
    b: 60,
    from: 35,
    to: 85,
    via: ['cut0', inner.clips[0].id],
    hidden: false,
  })
  assert.equal(uses[2].hidden, true)
  assert.equal(sequenceUsagePage(q, target, 34).total, 0)
  assert.equal(sequenceUsagePage(q, target, 85).total, 0)
  const page = sequenceUsagePage(q, target, 84, 100)
  assert.equal(page.uses.length, 100)
  assert.equal(page.uses[0].at, start(100) + 49)
  assert.equal(sequenceUsagePage(q, target, 40, 200).uses.length, 5)
  const invisible = sequenceUses({ ...q, muted: { V1: true } }, target)
  assert.ok(invisible.uses.every((x) => x.hidden))
  assert.match(describeView({ type: 'find_sequence', sequence: target, sourceFrame: 35 }, q, 0), /205개/)
  assert.equal(viewRequest('시퀀스 사용 위치 열기').name, 'sequenceUses')
  for (const n of [-1, 0.1, 150]) assert.throws(() => sequenceUsagePage(q, target, n))
  assert.throws(() => sequenceUses(q, 'missing'))
})
test('active child edits feed every instance and unrelated placements do not appear', () => {
  const opened = edit(q, { type: 'openSequence', id: 'cut0' })
  const changed = edit(opened, { type: 'change', id: inner.clips[0].id, patch: { offset: 0, len: 20 } })
  const ranges = sequenceUses(changed, target).uses
  assert.equal(ranges.length, 205)
  assert.deepEqual([ranges[0].a, ranges[0].b, ranges[0].from, ranges[0].to], [10, 15, 15, 20])
  assert.equal(sequenceUses({ ...q, clips: [base] }, target).uses.length, 0)
})
