import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, validate } from '../src/model.ts'
import { plan } from '../src/commands.ts'
import { parseCommands } from '../src/quick.ts'
test('feathered and inverted masks survive motion tracking, validation and deliberate reset', () => {
  const p = blank()
  p.assets = [{ id: 'a', name: 'A.mp4', kind: 'video', hasSound: true, frames: 300 }]
  p.clips = [clip(p.assets[0], 0)]
  const q = plan(p, [{ type: 'adjustment', a: 0, b: 90 }]).project
  const id = q.clips.at(-1).id
  const r = parseCommands(q, id, 15, '마스크 반전').project
  assert.deepEqual(r.clips[1].grade, { matte: 'ellipse', invertMask: true })
  const s = parseCommands(r, id, 15, '마스크 페더 36').project
  const t = plan(s, [
    {
      type: 'maskPath',
      id,
      width: 30,
      height: 20,
      points: [
        { x: 25, y: 75, frame: 0 },
        { x: 75, y: 50, frame: 89 },
      ],
      shape: 'round',
    },
  ]).project
  const g = validate(JSON.parse(JSON.stringify(t))).clips[1].grade
  assert.ok(g.invertMask && g.feather === 36 && g.matte === 'round')
  const clear = parseCommands(t, id, 15, '마스크 해제').project.clips[1].grade
  assert.deepEqual(clear, { crop: g.crop })
  for (const patch of [{ feather: -1 }, { feather: 109 }, { feather: 2.5 }, { invertMask: 'no' }]) {
    assert.throws(() => plan(q, [{ type: 'grade', id, patch }]))
    const invalid = structuredClone(t)
    Object.assign(invalid.clips[1].grade, patch)
    assert.throws(() => validate(invalid))
  }
})
