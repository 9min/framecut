import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, validate, edit } from '../src/model.ts'
import { plan } from '../src/commands.ts'
import { parseCommands } from '../src/quick.ts'
import { viewRequest } from '../src/view-commands.ts'
import { montage, montagePoints } from '../src/montage.ts'
const a = { id: 'a', kind: 'video', name: 'A.mp4', hasSound: true, frames: 300 }
const b = { ...a, id: 'b', name: 'B.mp4' }
const photo = { ...a, id: 'p', kind: 'image', name: 'sky.jpg', frames: 5, hasSound: false }
const sound = { ...a, id: 'music', kind: 'audio', name: 'Music.wav' }
const setup = () =>
  validate({
    ...blank(),
    assets: [a, b, photo, sound],
    clips: [clip(sound, 0, 'A1')],
    markers: [15, 45, 75, 165, 195],
  })
const op = {
  type: 'montage',
  lane: 'V2',
  sources: [{ asset: b.id, span: { a: 72, b: 192 } }, { asset: photo.id }],
  repeat: true,
}
test('assemble from marked source IN, lengthen stills and add a track without touching music', () => {
  const p = setup()
  const { project, clips } = montage(p, op)
  assert.deepEqual(project.tracks.order, ['V2', 'V1', 'A1'])
  assert.deepEqual(
    clips.map((c) => [c.asset, c.start, c.offset, c.len]),
    [
      ['b', 15, 72, 30],
      ['p', 45, 0, 30],
      ['b', 75, 72, 90],
      ['p', 165, 0, 30],
    ],
  )
  assert.equal(new Set(clips.map((c) => c.id)).size, 4)
  assert.ok(clips[0].muted && clips[2].muted)
  assert.deepEqual(p.markers, project.markers)
  assert.deepEqual(p.clips, [project.clips[0]])
  assert.equal(p.tracks, undefined)
})
test('repeat fills the chosen range once, keeps ties unique and supports variable source rates', () => {
  const p = setup()
  const options = {
    ...op,
    range: { a: 15, b: 150 },
    sources: [{ asset: a.id, span: { a: 30, b: 90 } }],
    method: 'speed',
    sound: true,
  }
  assert.deepEqual(montagePoints(p, options.range), [15, 45, 75, 150])
  const { clips } = montage(p, options)
  assert.deepEqual(
    clips.map((c) => [c.start, c.clock.from, c.clock.lo, c.clock.hi, c.muted]),
    [
      [15, 200, 30, 90, false],
      [45, 200, 30, 90, false],
      [75, 80, 30, 90, false],
    ],
  )
})
test('missing frames, ambiguous sources, hidden or locked tracks, collisions and overflow leave input intact', () => {
  const p = setup()
  const original = structuredClone(p)
  for (const overrides of [
    { lane: 'A1' },
    { sources: [] },
    { sources: [{ asset: 'missing' }] },
    { sources: [{ asset: 'music' }] },
    { sources: [{ asset: 'a', span: { a: 5, b: 20 } }] },
    { sources: [{ asset: 'a', span: { a: 80, b: 310 } }] },
    { method: 'speed', sources: [{ asset: 'a' }] },
    { range: { a: 10, b: 10 } },
    { range: { a: 0, b: 301 } },
    { sources: Array(5).fill({ asset: 'a' }) },
  ])
    assert.throws(() => montage(p, { ...op, ...overrides }))
  for (const key of ['locks', 'muted']) assert.throws(() => montage({ ...p, [key]: { V2: true } }, op))
  const occupied = edit(p, { type: 'add', clip: { ...clip(a, 125), len: 1, disabled: true } })
  assert.throws(() => montage(occupied, { ...op, lane: 'V1' }), /기존 컷/)
  assert.throws(() => montage({ ...p, markers: Array.from({ length: 202 }, (_, i) => i) }, op), /200/)
  assert.deepEqual(p, original)
  assert.throws(
    () => parseCommands({ ...p, assets: [...p.assets, { ...a, id: 'other' }] }, '', 0, 'V2 마커 배치 A.mp4'),
    /하나/,
  )
})
test('command previews use source order and default to muting while preserving unchecked intervals', () => {
  const p = setup()
  const next = parseCommands(p, '', 0, 'V2 마커에 반복 배치 B.mp4 | A.mp4')
  assert.deepEqual(
    next.project.clips.slice(1).map((c) => c.asset),
    ['b', 'a', 'b', 'a'],
  )
  const preview = plan(p, [{ ...op, repeat: false }])
  assert.equal(preview.project.clips.length, 3)
  assert.match(preview.changes[0], /V2 새 트랙/)
  assert.deepEqual(viewRequest('마커에 자동 배치 열기'), { type: 'open_panel', name: 'montage' })
  assert.equal(p.clips.length, 1)
})
