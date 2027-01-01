import test from 'node:test'
import assert from 'node:assert/strict'
import { prepareAgent } from '../src/agent-context.ts'
import { blank, clip } from '../src/model.ts'
function make(n = 20) {
  const p = blank()
  p.assets = ['selected', 'angle', 'outside'].map((id) => ({
    id,
    name: id + '.mp4',
    kind: 'video',
    width: 1920,
    height: 1080,
    frames: 420000,
    hasSound: true,
  }))
  p.clips = Array.from({ length: n }, (_, i) => ({
    ...clip(p.assets[i === 3 ? 0 : 2], 30 * i),
    id: 'c' + i,
    len: 30,
    text: i === 3 ? '여기' : '다른 내용',
  }))
  p.clips[3].rig = [
    { id: 'selected', delta: 0 },
    { id: 'angle', delta: -3 },
  ]
  p.markers = [2, 90, 98, 119, 120, 560]
  return {
    project: p,
    head: 118,
    selection: 'c3',
    selectedIds: ['c3'],
    prompt: '지금 선택한 컷',
    includeNotes: false,
  }
}
const read = (input, scope) => JSON.parse(prepareAgent(input, scope).json).project

test('large projects expose full duration and totals, include all angles, omit other clips, names and markers', () => {
  const input = make(9000)
  const r = prepareAgent(input, 'auto')
  assert.equal(r.mode, 'selected')
  assert.ok(r.json.length < 120000 && !r.json.includes('outside.mp4') && !r.json.includes('다른 내용'))
  const p = JSON.parse(r.json).project
  assert.deepEqual(
    p.assets.map((a) => a.id),
    ['selected', 'angle'],
  )
  assert.deepEqual(p.markers, [90, 98, 119])
  assert.equal(p.partial.clips, 9000)
  assert.equal(p.frames, 270000)
  assert.equal(p.clips.length, 1)
  assert.equal(input.project.clips.length, 9000)
  assert.throws(() => prepareAgent(input, 'all'), /12만/)
})
test('range is half open and a partial selection never implies a hidden selection', () => {
  const r = make()
  const a = read({ ...r, range: { a: 120, b: 151 } }, 'range')
  assert.deepEqual(
    a.clips.map((c) => c.id),
    ['c4', 'c5'],
  )
  assert.deepEqual(a.markers, [120])
  assert.deepEqual(a.selectedIds, [])
  assert.equal(a.selection, '')
  assert.equal(a.frames, 600)
  assert.throws(() => read(r, 'range'), /IN/)
  const exact = read(r, 'frame')
  assert.deepEqual(exact.partial.window, { a: 118, b: 119 })
  assert.equal(exact.clips.length, 1)
  assert.equal(read(r, 'auto').partial, undefined)
  assert.throws(() => read({ ...r, selectedIds: [] }, 'selected'), /먼저/)
})
test('automatically bound marker-heavy requests and keep a previous chat turn explicit', () => {
  const r = make()
  r.selectedIds = []
  r.selection = ''
  r.project.markers = Array.from({ length: 135000 }, (_, i) => i)
  r.history = [{ prompt: '이전 요청', answer: '수정', disposition: 'answer', revision: 1 }]
  const p = JSON.parse(prepareAgent(r, 'auto').json)
  assert.equal(p.project.partial.mode, 'nearby')
  assert.equal(p.project.partial.markers, 135000)
  assert.equal(p.project.markers.length, 419)
  assert.deepEqual(p.history, r.history)
})
