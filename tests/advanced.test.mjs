import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit, duration } from '../src/model.ts'
const p = blank(),
  asset = { id: 'a', frames: 300, kind: 'video' }
p.assets = [asset]
p.clips = [0, 100, 200].map((start) => ({ ...clip(asset, start), len: 100, offset: 10 }))
test('overwrite across two clips preserves time and trims both source borders', () => {
  const q = edit(p, { type: 'place', mode: 'overwrite', clip: { ...clip(asset, 85), len: 50 } })
  assert.equal(duration(q), 300)
  assert.deepEqual(
    q.clips.sort((a, b) => a.start - b.start).map((c) => [c.start, c.len, c.offset]),
    [
      [0, 85, 10],
      [85, 50, 0],
      [135, 65, 45],
      [200, 100, 10],
    ],
  )
})
test('insert preserves all media after the cutting point', () => {
  const q = edit(p, { type: 'place', mode: 'insert', clip: { ...clip(asset, 85), len: 50 } })
  assert.equal(duration(q), 350)
  assert.deepEqual(
    q.clips.sort((a, b) => a.start - b.start).map((c) => [c.start, c.len, c.offset]),
    [
      [0, 85, 10],
      [85, 50, 0],
      [135, 15, 95],
      [150, 100, 10],
      [250, 100, 10],
    ],
  )
})
test('one frame roll, slide and slip have distinct results', () => {
  const id = p.clips[1].id
  for (const [type, expect] of [
    [
      'slip',
      [
        [0, 100, 10],
        [100, 100, 11],
        [200, 100, 10],
      ],
    ],
    [
      'slide',
      [
        [0, 101, 10],
        [101, 100, 10],
        [201, 99, 11],
      ],
    ],
    [
      'roll',
      [
        [0, 100, 10],
        [100, 101, 10],
        [201, 99, 11],
      ],
    ],
  ]) {
    const q = edit(p, { type, id, delta: 1 })
    assert.deepEqual(
      q.clips.map((c) => [c.start, c.len, c.offset]),
      expect,
    )
  }
})
