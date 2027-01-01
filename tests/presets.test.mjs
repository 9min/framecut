import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit, validate, samePlayback } from '../src/model.ts'
import { plan, summarize } from '../src/commands.ts'
import { readPreset, presetFile } from '../src/preset-file.ts'
import { parseCommands } from '../src/quick.ts'
import { viewRequest } from '../src/view-commands.ts'

const name = '해질녘'
const look = { id: 'private-look-id', name: 'Amber.cube', size: 2, rgb: 'A'.repeat(32) }
function fixture() {
  const p = blank()
  const asset = { id: 'file', name: 'private.mp4', kind: 'video', frames: 300, hasSound: true }
  p.assets = [asset]
  p.looks = [look]
  p.clips = [
    {
      ...clip(asset, 0),
      temperature: 31,
      tint: 8,
      highlights: -20,
      contrast: 110,
      exposure: 0.75,
      grade: { look: look.id, amount: 58, matte: 'round' },
    },
    {
      ...clip(asset, 300),
      shadows: 21,
      opacity: 74,
      angle: 6,
      group: 'g',
      grade: { matte: 'ellipse', feather: 8, chroma: { color: '#00ff00', tolerance: 25, softness: 10 } },
    },
    { ...clip(asset, 300, 'A1'), group: 'g' },
  ]
  return validate(p)
}
test('group selection applies only to video, protects mask, key and motion, rejects stale or locked targets', () => {
  const p = fixture()
  const [a, b, sound] = p.clips
  const q = edit(p, { type: 'saveColorPreset', name, id: a.id })
  assert.ok(samePlayback(p, q))
  assert.equal(p.colorPresets, undefined)
  const apply = { type: 'applyColorPreset', ids: [sound.id], name }
  const result = edit(q, apply)
  assert.ok(!samePlayback(q, result))
  assert.equal(result.clips[2], sound)
  assert.equal(result.clips[0], a)
  assert.deepEqual(result.clips[1], {
    ...b,
    ...q.colorPresets[0].values,
    grade: { ...b.grade, look: look.id, amount: 58 },
  })
  assert.equal(result.clips[1].shadows, 0)
  assert.throws(() => edit(q, { ...apply, ids: [a.id, 'gone'] }))
  assert.throws(() => edit({ ...q, locks: { V1: true } }, apply), /잠겨/)
  assert.throws(() => edit(q, { type: 'saveColorPreset', name, id: b.id }), /이름/)
  const changed = edit(result, { type: 'saveColorPreset', name, id: a.id, withLut: false, replace: true })
  const before = edit(changed, { ...apply, ids: [a.id] })
  assert.deepEqual(before.clips[0].grade, a.grade)
  assert.equal(before.colorPresets[0].lut, undefined)
  const after = edit(before, { type: 'deleteColorPreset', name })
  assert.equal(after.clips, before.clips)
  assert.equal(after.colorPresets.length, 0)
  assert.ok(samePlayback(after, before))
})
test('color file contains no media, path or local ids. validates sizes, deduplicates LUTs and rejects extra fields', async () => {
  const p = fixture()
  p.looks = [{ ...look, name: 'media/private/path/Amber.cube' }]
  const q = edit(p, { type: 'saveColorPreset', id: p.clips[0].id, name })
  const blob = presetFile(q, q.colorPresets[0])
  const text = await blob.text()
  assert.ok(!text.includes('private'))
  assert.ok(!text.includes(p.id))
  const imported = await readPreset(blob)
  const target = edit(blank(), imported)
  assert.equal(target.looks.length, 1)
  assert.equal(target.looks[0].name, 'Amber.cube')
  assert.notEqual(target.looks[0].id, look.id)
  assert.equal(target.colorPresets[0].lut.look, target.looks[0].id)
  const existing = edit(p, imported)
  assert.equal(existing.looks.length, 1)
  assert.equal(existing.colorPresets[0].lut.look, look.id)
  assert.ok(!JSON.stringify(summarize(existing)).includes(look.rgb))
  assert.deepEqual(validate(JSON.parse(JSON.stringify(target))).colorPresets, target.colorPresets)
  const data = JSON.parse(text)
  for (const patch of [
    { version: 2 },
    { name: ' ' },
    { path: '/test' },
    { values: { ...data.values, exposure: 5 } },
    { values: { ...data.values, grade: {}, id: 'new' } },
    { values: { ...data.values, brightness: null } },
    { lut: { ...data.lut, size: 3 } },
    { lut: { ...data.lut, rgb: '!'.repeat(32) } },
    { lut: { ...data.lut, amount: 101 } },
    { lut: null },
  ])
    await assert.rejects(readPreset(new Blob([JSON.stringify({ ...data, ...patch })])))
  await assert.rejects(readPreset(new Blob([new Uint8Array(1200001)])))
  assert.throws(() =>
    validate({ ...p, colorPresets: [{ ...q.colorPresets[0], values: { ...data.values, asset: 'file' } }] }),
  )
  assert.throws(() => validate({ ...q, looks: [] }))
  assert.throws(() => validate({ ...q, colorPresets: Array(101).fill(q.colorPresets[0]) }))
})
test('named edits agree in chat and MCP, shared inside sequences, layer keeps its local crop and opacity', () => {
  const p = fixture()
  const [a, b] = p.clips
  const commands = parseCommands(p, a.id, 0, '색상 프리셋 해질녘 저장')
  const chat = parseCommands(commands.project, b.id, 300, '색상 프리셋 해질녘 적용')
  const batch = plan(p, [
    { type: 'saveColorPreset', id: a.id, name },
    { type: 'applyColorPreset', ids: [b.id], name },
  ])
  assert.deepEqual(chat.project, batch.project)
  assert.deepEqual(viewRequest('색상 프리셋 열기'), { type: 'open_panel', name: 'colorPresets' })
  assert.equal(
    parseCommands(chat.project, b.id, 300, '색상 프리셋 해질녘 삭제').project.colorPresets.length,
    0,
  )
  const nested = edit(commands.project, { type: 'nest', ids: [b.id] })
  const seq = nested.clips.at(-1)
  const p2 = edit(nested, { type: 'adjustment', a: 300, b: 600, opacity: 61 })
  const layer = p2.clips.at(-1)
  const crop = { top: 10, left: 12, right: 5, bottom: 1 }
  const p3 = edit(p2, { type: 'grade', id: layer.id, patch: { crop, pixelSize: 18 } })
  const p4 = edit(p3, { type: 'applyColorPreset', ids: [seq.id, layer.id], name })
  assert.equal(p4.clips.at(-1).temperature, 31)
  assert.equal(p4.clips.at(-1).opacity, 61)
  assert.equal(p4.clips.at(-1).grade.pixelSize, 18)
  assert.deepEqual(p4.clips.at(-1).grade.crop, crop)
  assert.equal(p4.clips.find((c) => c.id === seq.id).exposure, 0.75)
  const child = edit(p4, { type: 'openSequence', id: seq.id })
  assert.equal(child.colorPresets[0].name, name)
})
