import test from 'node:test'
import assert from 'node:assert/strict'
import { demo, edit } from '../src/model.ts'
import { parseCommands } from '../src/quick.ts'
import { plan } from '../src/commands.ts'
import { members } from '../src/selection.ts'
test('group across tracks is atomic, copies are independent and locked tracks reject', () => {
  const p = demo([]),
    ids = [p.clips[5].id, p.clips[8].id]
  const q = edit(p, { type: 'group', ids })
  const r = edit(q, { type: 'move', ids: [ids[1]], delta: 60 })
  assert.deepEqual(
    members(r, [ids[0]]).map((c) => c.start),
    [796, 635],
  )
  assert.equal(p.clips[5].start, 736)
  const dupe = edit(r, { type: 'duplicate', ids })
  assert.equal(dupe.clips.length, r.clips.length + 2)
  assert.notEqual(dupe.clips.at(-1).group, r.clips.at(-1).group)
  const locked = edit(q, { type: 'lock', lane: 'T1' })
  for (const type of ['discard', 'move', 'duplicate', 'ungroup', 'enabled', 'tag']) {
    assert.throws(() => edit(locked, { type, ids: [ids[0]], delta: 40 }), /잠겨/)
  }
  assert.throws(() => plan(q, [{ type: 'move', ids, delta: -40 }]), /겹칩니다/)
  assert.equal(parseCommands(q, ids[0], 0, '선택 2초 이동', ids).project.clips[5].start, 796)
  assert.equal(edit(q, { type: 'discard', ids: [ids[1]] }).clips.length, 7)
})
test('multiple selected adjacent clips move without colliding with themselves', () => {
  const p = demo([]),
    ids = p.clips.slice(1, 6).map((c) => c.id)
  const q = edit(p, { type: 'move', ids, delta: 1 })
  assert.equal(q.clips[1].start, 175)
  assert.equal(q.clips[5].start, 737)
  assert.throws(() => edit(p, { type: 'move', ids, delta: -1 }))
})
