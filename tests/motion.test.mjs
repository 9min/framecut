import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit, at } from '../src/model.ts'
import { pose } from '../src/motion.ts'
import { parseCommands } from '../src/quick.ts'
function setup() {
  const p = blank()
  const a = { id: 'a', frames: 300, kind: 'video' }
  p.assets = [a]
  p.clips = [clip(a, 0)]
  const id = p.clips[0].id
  const q = parseCommands(p, id, 0, '0초에 크기 100%\n4초에 크기 140%').project
  return { id, q }
}
test('source keyframes preserve the complete motion curve across cuts and ripples', () => {
  const { id, q } = setup()
  const cut = edit(q, { type: 'split', id, frame: 37 })
  const trimmed = edit(cut, { type: 'ripple', a: 76, b: 90 })
  for (let f = 0; f < 286; f++) {
    const c = trimmed.clips.find((x) => at(x, f))
    assert.deepEqual(pose(c, f), pose(q.clips[0], f >= 76 ? f + 14 : f))
  }
  assert.equal(pose(cut.clips[1], 60).scale, 120)
  assert.equal(pose(q.clips[0], 30).scale, 106.25)
})
test('hold, linear, reset and out-of-range validation', () => {
  const { id, q } = setup()
  for (const [curve, expected] of [
    ['hold', 100],
    ['linear', 110],
  ]) {
    const p = edit(q, { type: 'keyframe', id, frame: 0, patch: {}, curve })
    assert.equal(pose(p.clips[0], 30).scale, expected)
    assert.equal(pose(p.clips[0], 120).scale, 140)
  }
  assert.equal(pose(edit(q, { type: 'resetMotion', id }).clips[0], 120).scale, 100)
  assert.throws(() => edit(q, { type: 'keyframe', id, frame: 300, patch: { x: 50 } }))
  assert.throws(() => edit(q, { type: 'keyframe', id, frame: 0, patch: { opacity: -1 } }))
  assert.throws(() => edit(q, { type: 'change', id, patch: { scale: 190 } }))
})
