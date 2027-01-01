import test from 'node:test'
import assert from 'node:assert/strict'
import { actions } from '../src/model.ts'
import { operation, schemas, hints, transport } from '../src/commands.ts'
import { agentInput } from '../src/agent-input.ts'

test('every timeline action has a public edit operation or an explicit alternative', () => {
  const delegated = {
    add: 'caption and place construct a clip from text or an existing asset',
    import: 'choose media in browser before editing',
    importLook: 'choose local .cube in browser then apply via grade',
    importColorPreset: 'open colorPresets and choose a local file in the browser, then use applyColorPreset',
    clear: 'select and discard clips, or use the project menu to start over',
  }
  assert.ok(transport.safeParse({ type: 'open_panel', name: 'colorPresets' }).success)
  assert.ok(!operation.safeParse({ type: 'importColorPreset', preset: { name: 'Look' } }).success)
  const names = operation.options.map((item) => item.shape.type.value)
  assert.equal(names.length, new Set(names).size)
  assert.deepEqual(
    Object.keys(actions)
      .filter((k) => !names.includes(k))
      .sort(),
    Object.keys(delegated).sort(),
  )
  // Composite operations validate their inputs and build a preview through existing actions.
  const composite = {
    caption: 'create a title through add',
    closeGaps: 'validate and compact the chosen tracks in one preview',
    montage: 'build clips from existing assets and sequence boundaries, then import them in one preview',
  }
  assert.deepEqual(names.filter((k) => !Object.hasOwn(actions, k)).sort(), Object.keys(composite).sort())
  assert.deepEqual(Object.keys(schemas).sort(), Object.keys(hints).sort())
})
test('history is bounded and only text and approval state cross the local adapter', () => {
  const h = agentInput.shape.history
  const turn = { prompt: '이 컷을 확인해', answer: '확인했습니다', disposition: 'answer', revision: 1 }
  assert.equal(h.safeParse(Array(6).fill(turn)).success, true)
  assert.equal(h.safeParse(Array(7).fill(turn)).success, false)
  assert.equal(h.safeParse([{ ...turn, media: 'file' }]).success, false)
  assert.equal(h.safeParse([{ ...turn, disposition: 'execute' }]).success, false)
})
