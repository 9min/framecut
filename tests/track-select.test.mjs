import test from 'node:test'
import assert from 'node:assert/strict'
import { blank } from '../src/model.ts'
import { trackSelection, selected, members } from '../src/selection.ts'
import { transport } from '../src/commands.ts'

test('sparse and dense sets preserve input priority and original order of all companions', () => {
  const p = {
    clips: Array.from({ length: 9000 }, (_, i) => ({
      id: 'c' + i,
      group: i % 5 === 0 ? undefined : 'g' + (i % 31),
    })),
  }
  for (const n of [0, 1, 2, 30, 64, 257, 4000, 9000]) {
    const ids = Array.from({ length: n }, (_, i) => 'c' + ((i * 2039 + 7) % 9000))
    if (n > 1) ids.push('stale', ids[0])
    const chosen = new Set(ids)
    const groups = new Set(p.clips.filter((c) => chosen.has(c.id) && c.group).map((c) => c.group))
    const expected = p.clips.filter((c) => chosen.has(c.id) || groups.has(c.group))
    const valid = new Set(expected.map((c) => c.id))
    const ordered = [...new Set([...ids.filter((id) => valid.has(id)), ...valid])]
    assert.deepEqual(members(p, ids), expected)
    assert.deepEqual(selected(p, ids), ordered)
  }
})

function sequence() {
  return {
    ...blank(),
    clips: [
      { id: 'first', lane: 'V1', start: 0, len: 30 },
      { id: 'over', lane: 'T1', start: 10, len: 60 },
      { id: 'cut', lane: 'V1', start: 30, len: 30, group: 'pair' },
      { id: 'final', lane: 'V1', start: 60, len: 30 },
      { id: 'linked', lane: 'A1', start: 91, len: 30, group: 'pair' },
    ],
  }
}
test('clip boundaries prioritize the anchor and include a whole linked pair across tracks', () => {
  const p = sequence()
  const before = trackSelection(p, { direction: 'backward', clipId: 'cut', lane: 'V1' }, 19)
  assert.deepEqual(before, { frame: 60, keys: ['cut', 'first', 'linked'] })
  assert.deepEqual(trackSelection(p, { direction: 'forward', clipId: 'cut' }, 19), {
    frame: 30,
    keys: ['cut', 'final', 'linked'],
  })
  assert.deepEqual(trackSelection(p, { direction: 'forward', frame: 60 }, 19).keys, [
    'final',
    'linked',
    'cut',
  ])
  assert.deepEqual(trackSelection(p, { direction: 'backward' }, 30).keys, ['first'])
  assert.deepEqual(trackSelection(p, { direction: 'backward', frame: 29 }, 60).keys, [])
  assert.deepEqual(trackSelection(p, { direction: 'forward', lane: 'T1' }, 30).keys, [])
})
test('a locked companion blocks an entire group in both directions, independent of its row order', () => {
  const p = sequence()
  for (const lane of ['V1', 'A1']) {
    p.locks = { [lane]: true }
    for (const direction of ['backward', 'forward']) {
      const { keys } = trackSelection(p, { direction, clipId: 'cut' }, 0)
      assert.deepEqual(keys, lane === 'V1' ? [] : [direction === 'forward' ? 'final' : 'first'])
    }
  }
})
test('missing and incompatible boundaries are reported before changing selection', () => {
  const p = sequence()
  const op = { type: 'track_select', direction: 'backward' }
  for (const patch of [{ lane: 'V8' }, { clipId: 'missing' }, { frame: 30, clipId: 'cut' }]) {
    assert.throws(() => trackSelection(p, transport.parse({ ...op, ...patch }), 11), /클립|트랙/)
  }
  for (const patch of [{ direction: 'left' }, { frame: -1 }, { frame: 1.25 }, { lane: 'V9' }, { bogus: 4 }]) {
    assert.equal(transport.safeParse({ ...op, ...patch }).success, false)
  }
})
