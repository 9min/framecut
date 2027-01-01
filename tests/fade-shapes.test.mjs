import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit, validate } from '../src/model.ts'
import { plan } from '../src/commands.ts'
import { parseCommands } from '../src/quick.ts'
import { shapeLevel, fadeLevel, visibleFade, fadeShapes } from '../src/fades.ts'

const a = { kind: 'video', id: 'first', name: 'first.mov', frames: 300, hasSound: true }
const b = { ...a, id: 'second', name: 'second.mov' }
const source = clip(a, 0)
const id = source.id
const project = validate({ ...blank(), assets: [a, b], clips: [source, clip(a, 300)] })
const input = { type: 'fade', id, side: 'in', frames: 60, curve: 'power' }

test('audio ramps have bounded, monotonic gains and complementary power', () => {
  for (const curve of fadeShapes) {
    assert.equal(shapeLevel(-1, curve), 0)
    assert.equal(shapeLevel(10, curve), 1)
    for (let i = 0; i < 1024; i++) assert.ok(shapeLevel(i / 1024, curve) < shapeLevel((i + 1) / 1024, curve))
  }
  for (let i = 0; i <= 1024; i++) {
    const t = i / 1024
    assert.ok(Math.abs(shapeLevel(t, 'power') ** 2 + shapeLevel(1 - t, 'power') ** 2 - 1) < 1e-12)
    assert.equal(shapeLevel(t, 'smooth') + shapeLevel(1 - t, 'smooth'), 1)
  }
  assert.equal(shapeLevel(0.25), 0.25)
  assert.equal(shapeLevel(0.25, 'smooth'), 0.15625)
  assert.equal(shapeLevel(0.25, 'quadratic'), 0.0625)
})

test('chat, undoable commands and legacy fades agree, reject unknown curves at load and edit', () => {
  const op = parseCommands(project, id, 0, '페이드 인 2초 일정 파워').project
  const result = plan(project, [input]).project
  assert.deepEqual(op.clips[0].fadeIn, result.clips[0].fadeIn)
  assert.equal(parseCommands(op, id, 0, '페이드 인 3초').project.clips[0].fadeIn.curve, 'power')
  assert.deepEqual(parseCommands(op, id, 0, '페이드 인 2초 선형').project.clips[0].fadeIn, { a: 0, b: 60 })
  assert.equal(parseCommands(op, id, 0, '페이드 인 0초').project.clips[0].fadeIn, undefined)
  assert.equal(parseCommands(op, id, 0, '페이드 아웃 2초 s자').project.clips[0].fadeOut.curve, 'smooth')
  assert.throws(() => plan(project, [{ ...input, curve: 'invalid' }]))
  assert.throws(() => edit(project, { ...input, curve: 'invalid' }))
  assert.throws(() =>
    validate({ ...project, clips: [{ ...source, fadeOut: { a: 70, b: 150, curve: 'invalid' } }] }),
  )
  assert.equal(project.clips[0].fadeIn, undefined)
})
test('after splitting, changing curve and retiming or replacing source keep the ramp phase', () => {
  const p = edit(edit(project, input), { type: 'split', id, frame: 30 })
  const tail = p.clips.find((c) => c.start === 30)
  const f = visibleFade(tail, 'in')
  assert.equal(f, 30)
  assert.ok(Math.abs(fadeLevel(tail, 30) - Math.SQRT1_2) < 1e-12)
  const q = edit(p, { ...input, id: tail.id, frames: f, curve: 'quadratic' })
  assert.equal(
    fadeLevel(
      q.clips.find((c) => c.id === tail.id),
      30,
    ),
    0.25,
  )
  for (const op of [
    { type: 'speed', from: 50 },
    { type: 'replaceSource', asset: b.id, offset: 0 },
  ]) {
    const c = edit(q, { ...op, id: tail.id }).clips.find((c) => c.id === tail.id)
    assert.equal(fadeLevel(c, c.offset), 0.25)
    assert.equal(fadeLevel(c, c.offset + c.len / 18), 0.5625)
  }
})
test('pasting onto an equally long clipped fade starts a new ramp and carries the source curve', () => {
  const p = structuredClone(edit(project, input))
  const target = p.clips[1]
  target.offset = 15
  target.len = 285
  target.fadeIn = { a: 0, b: 72, curve: 'smooth' }
  const q = edit(p, { type: 'pasteAttributes', sourceId: id, ids: [target.id], fields: ['fades'] })
  assert.deepEqual(q.clips[1].fadeIn, { a: 15, b: 72, curve: 'power' })
})
