import assert from 'node:assert/strict'
import test from 'node:test'
import { blank, clip, edit, validate } from '../src/model.ts'
import { blendLabels, blendModes } from '../src/blends.ts'
import { summarize, plan, operation } from '../src/commands.ts'
import { agentInput } from '../src/agent-input.ts'
import { parseCommands } from '../src/quick.ts'
import { sampleSource } from '../src/balance.ts'

function scene() {
  const p = blank()
  p.assets = [
    { id: 'src', name: 'untitled', kind: 'video', frames: 80, hasSound: true, width: 640, height: 360 },
  ]
  p.clips = ['V1', 'V2'].map((l) => clip(p.assets[0], 0, l))
  return validate(p)
}
test('blend commands validate, round trip the agent context, and leave opacity unchanged', () => {
  const p = scene()
  const id = p.clips[1].id
  for (const blend of blendModes) {
    const op = operation.parse({ type: 'change', id, patch: { blend } })
    const { project, changes } = plan(p, [op])
    assert.ok(changes[0].includes('혼합 모드 → ' + blendLabels[blend]))
    assert.equal(
      agentInput.shape.project.parse({ ...summarize(project), head: 3, selection: id }).clips[1].blend,
      blend,
    )
    assert.equal(parseCommands(p, id, 3, '혼합 모드 ' + blendLabels[blend]).project.clips[1].blend, blend)
    assert.equal(parseCommands(p, id, 3, '블렌드 ' + blend + ' 적용').project.clips[1].blend, blend)
    assert.equal(project.clips[1].opacity, 100)
  }
  assert.equal(p.clips[1].blend, undefined)
  for (const blend of ['copy', 'destination-in', 'source-in', '__proto__', null, 5]) {
    const op = { type: 'change', id, patch: { blend } }
    assert.equal(operation.safeParse(op).success, false)
    assert.throws(() => edit(p, op), /혼합 모드/)
  }
  for (const lane of ['A1', 'T1']) {
    const c = clip(lane === 'T1' ? undefined : p.assets[0], 0, lane)
    c.blend = 'screen'
    assert.throws(() => validate({ ...p, clips: [c] }), /혼합 모드/)
  }
  const locked = { ...p, locks: { V2: true } }
  assert.throws(() => parseCommands(locked, id, 3, '혼합 스크린'), /잠/)
})
test('independent blend paste, underlying color samples, nested expansion guard and audio detach', () => {
  const p = scene()
  const [a, b] = p.clips
  b.blend = 'screen'
  b.opacity = 50
  const animated = edit(p, { type: 'keyframe', id: b.id, frame: 3, patch: { opacity: 20 } })
  const cleared = edit(animated, {
    type: 'keyframe',
    id: b.id,
    frame: 4,
    patch: { opacity: 100, blend: 'normal' },
  }).clips[1]
  assert.equal(cleared.blend, 'normal')
  assert.deepEqual(
    cleared.motion.map((k) => k.opacity),
    [20, 100],
  )
  assert.ok(cleared.motion.every((k) => !('blend' in k)))
  const sample = sampleSource(p, b, 2)
  assert.equal(sample.clips[0].id, a.id)
  assert.equal(sample.clips[1].blend, undefined)
  const transfer = edit(p, { type: 'pasteAttributes', sourceId: b.id, ids: [a.id], fields: ['blend'] })
  assert.equal(transfer.clips[0].blend, 'screen')
  assert.equal(transfer.clips[0].opacity, 100)
  const copied = edit(p, { type: 'pasteAttributes', sourceId: b.id, ids: [a.id], fields: ['motion'] })
  assert.equal(copied.clips[0].blend, undefined)
  assert.equal(copied.clips[0].opacity, 50)
  const audio = edit(p, { type: 'detachAudio', id: b.id })
  assert.equal(audio.clips.at(-1).blend, undefined)
  const nested = edit(p, { type: 'nest', ids: [b.id] })
  const id = nested.clips.find((c) => c.sequence).id
  const overlay = edit(nested, { type: 'change', id, patch: { blend: 'overlay' } })
  assert.throws(() => edit(overlay, { type: 'expandSequence', id }), /혼합 모드/)
  const normal = parseCommands(overlay, id, 2, '혼합 모드 해제').project
  assert.ok(edit(normal, { type: 'expandSequence', id }).clips.some((c) => c.blend === 'screen'))
})
