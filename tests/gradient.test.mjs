import assert from 'node:assert/strict'
import test from 'node:test'
import { blank, clip, edit, validate } from '../src/model.ts'
import { sky, vignette } from '../src/gradient.ts'
import { recipes, layerPreset, activeRecipe } from '../src/adjustment.ts'
import { plan } from '../src/commands.ts'
import { parseCommands } from '../src/quick.ts'
const p = blank()
p.assets = [{ id: 'one', kind: 'video', frames: 150, hasSound: false, name: 'One' }]
p.clips = [clip(p.assets[0], 0)]
const { id } = p.clips[0]
const op = (gradient) => ({ type: 'grade', id, patch: { gradient } })
test('gradient commands preserve masks, invert independently and clear without discarding a grade', () => {
  const q = edit(p, { type: 'grade', id, patch: { matte: 'ellipse', feather: 22, invertMask: true } })
  const a = parseCommands(q, id, 0, '그라데이션 마스크 선형').project
  assert.deepEqual(a.clips[0].grade.gradient, sky)
  const b = parseCommands(a, id, 0, '그라데이션 반전').project
  assert.deepEqual(b.clips[0].grade, { ...q.clips[0].grade, gradient: { ...sky, reverse: true } })
  const c = parseCommands(b, id, 0, '그라데이션 해제').project
  assert.deepEqual(c.clips[0].grade, q.clips[0].grade)
  const d = edit(b, { type: 'nest', ids: [id] })
  const restored = validate(JSON.parse(JSON.stringify(d)))
  assert.deepEqual(restored.sequences[0].clips[0].grade, b.clips[0].grade)
  assert.match(plan(p, [op(vignette)]).changes[0], /그라데이션 방사형/)
})
test('vignette and sky presets work on an adjustment and keep the previous polygon', () => {
  for (const [preset, gradient, name] of [
    ['vignette', vignette, '비네팅'],
    ['sky', sky, '하늘 보정'],
  ]) {
    const layer = parseCommands(p, id, 0, '0초부터 2초까지 ' + name + ' 조정 레이어').project.clips.at(-1)
    assert.equal(layer.adjustment, true)
    assert.ok(activeRecipe(layer, recipes[preset]))
    assert.deepEqual(layer.grade.gradient, gradient)
    const polygon = [
      { x: 0, y: 0 },
      { x: 0, y: 100 },
      { x: 100, y: 50 },
    ]
    const src = { ...layer, grade: { polygon } }
    const patch = layerPreset(src, recipes[preset])
    assert.deepEqual(patch.grade, { gradient, polygon })
    const reset = layerPreset({ ...src, ...patch }, recipes.neutral)
    assert.deepEqual(reset.grade.polygon, polygon)
    assert.equal(reset.grade.gradient, undefined)
  }
})
test('reject malformed, zero-length and off-picture gradients on load and through MCP', () => {
  for (const diff of [
    { kind: 'other' },
    { x2: 50, y2: 12 },
    { y2: 12.5 },
    { x1: -5 },
    { y1: 101 },
    { hold: 96 },
    { reverse: 'false' },
    { y1: NaN },
    { extra: 42 },
  ]) {
    const gradient = { ...sky, ...diff }
    assert.throws(() => plan(p, [op(gradient)]))
    assert.throws(() => validate({ ...p, clips: [{ ...p.clips[0], grade: { gradient } }] }))
  }
  assert.throws(() => edit({ ...p, locks: { V1: true } }, op(sky)), /잠겨/)
})
