import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, validate } from '../src/model.ts'
import { plan } from '../src/commands.ts'
import { parseCommands } from '../src/quick.ts'
test('mosaic survives a project round trip, uses a bounded block scale, and preserves the mask when cleared', () => {
  const p = blank()
  p.assets = [{ id: 'a', name: 'A.mp4', hasSound: true, kind: 'video', frames: 360 }]
  p.clips = [clip(p.assets[0], 0)]
  const q = plan(p, [{ type: 'adjustment', a: 0, b: 90 }]).project
  const id = q.clips[1].id
  const apply = (pixelSize) =>
    plan(q, [{ type: 'grade', id, patch: { pixelSize, matte: 'ellipse' } }]).project
  const graded = apply(36)
  validate(JSON.parse(JSON.stringify(graded)))
  assert.equal(parseCommands(graded, id, 12, '모자이크 72').project.clips[1].grade.pixelSize, 72)
  const clear = parseCommands(graded, id, 12, '모자이크 끄기').project
  assert.deepEqual(clear.clips[1].grade, { matte: 'ellipse' })
  assert.equal(graded.clips[1].grade.pixelSize, 36)
  for (const v of [3, 3.5, 217, Infinity, NaN, '8']) {
    assert.throws(() => apply(v))
    const invalid = structuredClone(graded)
    invalid.clips[1].grade.pixelSize = v
    assert.throws(() => validate(invalid))
  }
})
