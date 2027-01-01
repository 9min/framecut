import test from 'node:test'
import assert from 'node:assert/strict'
import { demo, edit, samePlayback, stop } from '../src/model.ts'
test('render identity survives marker, grouping and simple cuts in either history direction', () => {
  const p = demo([])
  const cut = edit(p, { type: 'split', id: p.clips[0].id, frame: 60 })
  const marked = edit(cut, { type: 'marker', frame: 63 })
  const grouped = edit(marked, { type: 'group', ids: [marked.clips[0].id, marked.clips[1].id] })
  assert.ok(samePlayback(grouped, p) && samePlayback(p, grouped))
  assert.equal(samePlayback(p, structuredClone(p)), false)
  const changed = edit(grouped, { type: 'change', id: p.clips[0].id, patch: { brightness: 120 } })
  assert.equal(samePlayback(grouped, changed), false)
  assert.equal(samePlayback(p, edit(p, { type: 'mute', lane: 'V1' })), false)
})
test('shortened transition forces playback invalidation, distant split preserves it', () => {
  const p = demo([]),
    c = p.clips[0]
  const q = edit(p, { type: 'transition', id: c.id, kind: 'dissolve', frames: 30 })
  assert.equal(samePlayback(p, q), false)
  assert.ok(samePlayback(q, edit(q, { type: 'split', id: c.id, frame: 60 })))
  assert.equal(samePlayback(q, edit(q, { type: 'split', id: c.id, frame: stop(c) - 8 })), false)
  assert.equal(samePlayback(q, edit(q, { type: 'cutAll', ids: [q.clips[1].id], frame: stop(c) + 4 })), false)
})
