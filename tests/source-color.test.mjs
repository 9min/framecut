import assert from 'node:assert/strict'
import test from 'node:test'
import { blank, clip, edit, validate } from '../src/model.ts'
import { sourceScope } from '../src/source-color.ts'
import { cameraGrid, cameraRun } from '../src/multicam.ts'
import { plan, operation, summarize } from '../src/commands.ts'
import { parseCommands } from '../src/quick.ts'
import { agentInput } from '../src/agent-input.ts'
const action = { type: 'sourceColor', asset: 'b', name: '푸른 바다' }
const initial = () => {
  const p = blank()
  p.assets = ['a', 'b'].map((id) => ({
    id,
    name: id + '.mp4',
    kind: 'video',
    hasSound: true,
    width: 1920,
    height: 1080,
    frames: 300,
  }))
  const c = { ...clip(p.assets[0], 0), len: 200, brightness: 81, temperature: -17 }
  p.clips = [c]
  const saved = edit(p, { type: 'saveColorPreset', name: action.name, id: c.id })
  return edit(saved, {
    type: 'multicam',
    id: c.id,
    angles: [
      { id: 'a', delta: 0 },
      { id: 'b', delta: 4 },
    ],
    cuts: [1, 2, 1, 2].map((camera, i) => ({ frame: 50 * i, camera })),
  })
}
test('one global correction travels with the camera through recuts, replacement, drift and flattening', () => {
  const p = initial(),
    id = p.clips[1].id
  const { project: q, changes } = plan(p, [operation.parse(action)])
  assert.match(changes[0], /시퀀스 1개 · 원본 사용 컷 2개/)
  assert.equal(q.assets[1].sourceColor.values.temperature, -17)
  assert.equal(q.assets[0], p.assets[0])
  assert.equal(p.assets[1].sourceColor, undefined)
  assert.deepEqual(q.clips, p.clips)
  assert.deepEqual(parseCommands(p, id, 55, '원본 프리셋 푸른 바다 적용').project, q)
  assert.equal(parseCommands(q, id, 55, '원본 색 보정 해제').project.assets[1].sourceColor, undefined)
  const ctx = agentInput.shape.project.parse({ ...summarize(q), selection: id, head: 55 })
  assert.equal(ctx.assets[1].sourceColor, action.name)
  const session = cameraRun(q, q.clips[1])
  assert.equal(session.run.length, 4)
  const angles = [session.angles[0], { id: 'b', delta: 4, drift: { a: 0, b: 198, change: 2 } }]
  const synced = edit(q, { type: 'multicam', id, angles, cuts: session.cuts })
  const grid = cameraGrid(synced, session.first, session.end, angles)
  assert.equal(grid.assets[1].sourceColor.name, action.name)
  const rolled = edit(synced, { type: 'cameraRoll', id, frame: 56, delta: -7 })
  assert.equal(rolled.clips[1].start, 43)
  const swapped = edit(rolled, { type: 'cameraReplace', id, frame: 0, camera: 2 })
  assert.equal(swapped.clips[0].visual.id, 'b')
  const flat = edit(rolled, { type: 'flattenCamera', id })
  assert.equal(sourceScope(flat, 'b').count, 2)
  assert.deepEqual(flat.assets[1].sourceColor, q.assets[1].sourceColor)
})
test('count unique source uses in a shared child, block locked placements even inside the child editor', () => {
  const p = initial()
  const nested = edit(p, { type: 'nest', ids: p.clips.map((c) => c.id) })
  const instance = nested.clips[0]
  const twice = edit(nested, { type: 'placeSequence', sequence: instance.sequence, lane: 'V1', frame: 210 })
  const open = edit(twice, { type: 'openSequence', id: instance.id })
  assert.deepEqual(sourceScope(open, 'b'), { count: 2, timelines: 1, locked: '' })
  const scoped = { ...open, focus: { ...open.focus, root: { ...open.focus.root, locks: { V1: true } } } }
  assert.throws(() => edit(scoped, action), /메인 · V1/)
  const next = edit(edit(open, action), { type: 'closeSequence' })
  assert.equal(next.assets[1].sourceColor.name, action.name)
  const lock = { ...next, sequences: next.sequences.map((s) => ({ ...s, locks: { V1: true } })) }
  assert.throws(() => edit(lock, { ...action, name: null }), /V1 트랙/)
  assert.throws(() => edit({ ...p, locks: { V1: true } }, action), /잠겨/)
})
test('camera correction is an immutable preset snapshot, validated after restore, including images', () => {
  const p = initial(),
    id = p.clips[0].id
  const q = edit(p, action)
  const changed = edit(edit(q, { type: 'change', id, patch: { temperature: 20 } }), {
    type: 'saveColorPreset',
    name: action.name,
    id,
    replace: true,
  })
  assert.equal(changed.colorPresets[0].values.temperature, 20)
  const removed = edit(changed, { type: 'deleteColorPreset', name: action.name })
  const after = validate(JSON.parse(JSON.stringify(removed)))
  assert.equal(after.assets[1].sourceColor.values.temperature, -17)
  assert.throws(() => edit(after, action), /프리셋/)
  assert.throws(() => edit(p, { ...action, name: null }), /없습니다/)
  assert.throws(() => edit(p, { ...action, asset: 'missing' }), /원본/)
  assert.throws(
    () =>
      validate({
        ...p,
        assets: [...p.assets, { ...p.assets[0], id: 'c', kind: 'audio', sourceColor: p.colorPresets[0] }],
      }),
    /영상과 사진/,
  )
  const image = { ...p.assets[0], id: 'still', kind: 'image', hasSound: false }
  assert.equal(
    edit({ ...p, assets: [...p.assets, image] }, { ...action, asset: image.id }).assets.at(-1).sourceColor
      .name,
    action.name,
  )
  after.assets[1].sourceColor.lut = { look: 'bad', amount: 20 }
  assert.throws(() => validate(after), /LUT/)
  after.assets[1].sourceColor = null
  assert.throws(() => validate(after), /프리셋/)
})

test('promote one correction to the multicam picture, keep geometry and restrict moves to exact matches', () => {
  const p = initial(),
    c = p.clips[1]
  c.grade = { matte: 'ellipse', feather: 23 }
  c.angle = -21
  const move = { ...action, moveFrom: c.id }
  const { project: q, changes } = plan(p, [operation.parse(move)])
  assert.match(changes[0], /원본으로 이동/)
  assert.deepEqual(parseCommands(p, c.id, 55, '원본으로 프리셋 푸른 바다 옮기기').project, q)
  assert.equal(q.assets[1].sourceColor.name, action.name)
  assert.equal(q.clips[1].brightness, 100)
  assert.equal(q.clips[1].temperature, 0)
  assert.equal(q.clips[1].angle, -21)
  assert.deepEqual(q.clips[1].grade, c.grade)
  assert.equal(q.clips[3].temperature, -17)
  assert.equal(c.temperature, -17)
  assert.throws(() => edit(q, move), /이미 원본/)
  assert.throws(() => edit(p, { ...move, name: null }), /보정/)
  assert.throws(() => edit(p, { ...move, moveFrom: p.clips[0].id }), /이 원본/)
  assert.throws(
    () => edit(edit(p, { type: 'change', id: c.id, patch: { contrast: 116 } }), move),
    /같은 색상/,
  )
  assert.throws(() => edit(edit(p, { type: 'grade', id: c.id, patch: { pixelSize: 36 } }), move), /모자이크/)
  assert.throws(() => edit({ ...p, locks: { V1: true } }, move), /잠겨/)
})
test('promoting from a shared sequence respects parent locks and persists when closed', () => {
  const p = initial()
  const next = edit(p, { type: 'nest', ids: p.clips.map((c) => c.id) })
  const child = edit(next, { type: 'openSequence', id: next.clips[0].id })
  const move = { ...action, moveFrom: child.clips[1].id }
  const locked = { ...child, focus: { ...child.focus, root: { ...child.focus.root, locks: { V1: true } } } }
  assert.throws(() => edit(locked, move), /잠겨/)
  const parent = edit(edit(child, move), { type: 'closeSequence' })
  assert.equal(parent.assets[1].sourceColor.values.temperature, -17)
  assert.equal(parent.sequences[0].clips[1].temperature, 0)
})
