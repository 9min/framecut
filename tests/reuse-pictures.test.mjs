import assert from 'node:assert/strict'
import test from 'node:test'
import { blank, clip, edit, samePlayback, samePictures } from '../src/model.ts'

const p = blank()
p.assets = [{ id: 'a', name: 'a', kind: 'video', frames: 100, hasSound: true }]
const first = clip(p.assets[0], 0)
const id = first.id
p.clips = [first]
test('the audio stream can change under the same pictures including after undo and plain cuts', () => {
  let q = p
  for (const op of [
    { type: 'change', id, patch: { muted: true } },
    { type: 'change', id, patch: { muted: false, audioChannels: 'left' } },
    { type: 'mixer', bus: 'master', patch: { gain: -3 } },
    { type: 'fade', side: 'in', id, frames: 10 },
    { type: 'detachAudio', id },
  ]) {
    q = edit(q, op)
    assert.ok(samePictures(q, p))
    assert.equal(samePlayback(q, p), false)
  }
  const split = edit(q, { type: 'split', id, frame: 34 })
  assert.ok(samePictures(split, p))
  assert.ok(samePlayback(split, q))
})
test('combining a visual change with a sound edit invalidates the picture stream even if the clock is unchanged', () => {
  const graded = edit(p, { type: 'change', id, patch: { brightness: 12, gain: 1 } })
  const muted = edit(graded, { type: 'change', id, patch: { muted: true } })
  assert.ok(!samePictures(p, graded))
  assert.ok(!samePictures(p, muted))
  assert.ok(samePictures(graded, muted))
  assert.ok(!samePictures(p, structuredClone(p)))
  assert.ok(!samePictures(p, edit(p, { type: 'change', id, patch: { disabled: true } })))
})
