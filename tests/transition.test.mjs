import test from 'node:test'
import assert from 'node:assert/strict'
import { demo, edit, stop } from '../src/model.ts'
import { parseCommands } from '../src/quick.ts'
import { plan } from '../src/commands.ts'
import { seams } from '../src/transitions.ts'
test('transitions attach only to an adjacent pair, survive split and duplicate', () => {
  const p = demo([]),
    [a, b] = p.clips
  const q = parseCommands(p, a.id, 0, '디졸브 1초').project
  assert.equal(q.clips[0].exit.target, b.id)
  assert.equal(q.clips[0].exit.frames, 30)
  const s = seams(q, b.start + 3, b.start + 4)
  assert.equal(s.get(q.clips[1]).before.start, stop(a) - 15)
  const cut = edit(q, { type: 'split', id: a.id, frame: stop(a) - 24 })
  assert.equal(cut.clips[0].exit, undefined)
  assert.equal(cut.clips.at(-1).exit.frames, 24)
  const copy = edit(q, { type: 'duplicate', ids: [a.id, b.id] })
  assert.equal(copy.clips.at(-2).exit.target, copy.clips.at(-1).id)
  assert.equal(edit(q, { type: 'remove', id: b.id }).clips[0].exit, undefined)
  assert.throws(() => plan(q, [{ type: 'transition', id: q.clips[5].id, kind: 'black' }]))
  assert.throws(() => plan({ ...q, locks: { V1: true } }, [{ type: 'transition', id: a.id, kind: 'black' }]))
})

test('repair only missing legacy transition IDs across exactly adjacent clips on the same track', async () => {
  const { reconnectExits } = await import('../src/transitions.ts')
  const p = demo([])
  const [a, b] = p.clips
  a.exit = { target: 'old-id', kind: 'dissolve', frames: 20 }
  const repaired = reconnectExits(p)
  assert.equal(repaired.clips[0].exit.target, b.id)
  assert.equal(a.exit.target, 'old-id')
  assert.equal(seams(repaired, 0, 900).size, 2)
  b.start++
  assert.equal(seams(reconnectExits(p), 0, 900).size, 0)
  b.start--
  b.lane = 'V2'
  assert.equal(seams(reconnectExits(p), 0, 900).size, 0)
})
