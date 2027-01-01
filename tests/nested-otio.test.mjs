import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit, validate } from '../src/model.ts'
import { interchange, importCuts } from '../src/interchange.ts'

function setup() {
  const a = { id: 'a', name: '외부 A.mp4', kind: 'video', hasSound: true, frames: 240 }
  const b = { ...a, id: 'b', name: 'B.mp4' }
  const mic = { ...a, id: 'm', kind: 'audio', name: 'boom.wav' }
  let p = blank()
  p.assets = [a, b, mic]
  p.clips = [
    { ...clip(a, 0), len: 60, offset: 4 },
    { ...clip(b, 75), len: 45, offset: 15 },
    { ...clip(mic, 18), len: 90 },
  ]
  p = edit(p, { type: 'nest', name: '테이크', ids: p.clips.map((c) => c.id) })
  p = edit(p, { type: 'nest', name: '대화', ids: [p.clips[0].id] })
  p = edit(p, { type: 'placeSequence', sequence: p.clips[0].sequence, frame: 150, lane: 'V1' })
  p.sequences[0].markers = [17, 119]
  p.sequences[1].frames = 140
  p.clips[0] = { ...p.clips[0], len: 89, offset: 11 }
  p.clips[1] = { ...p.clips[1], len: 110, offset: 30, muted: true }
  p.markers = [45, 233]
  return validate(p)
}
test('OTIO carries trimmed nested stacks, silent instances, interior markers, blank tails and shared definitions', () => {
  const p = setup(),
    json = interchange(p, 'otio')
  const root = JSON.parse(json)
  const [first, gap, second] = root.tracks.children[0].children
  assert.equal(first.OTIO_SCHEMA, 'Stack.1')
  assert.equal(first.source_range.start_time.value, 11)
  assert.equal(first.metadata.Framecut.ref, second.metadata.Framecut.ref)
  assert.equal(gap.source_range.duration.value, 61)
  assert.equal(second.children[0].children[1].source_range.duration.value, 20)
  const internal = second.children[0].children[0].children
  assert.deepEqual(
    internal.map((t) => t.kind),
    ['Video', 'Audio', 'Audio'],
  )
  assert.deepEqual(
    internal.map((t) => t.enabled),
    [true, false, false],
  )
  const q = importCuts(json, 'otio', p)
  assert.equal(q.sequences.length, 2)
  assert.deepEqual(
    q.sequences.map((s) => s.frames),
    [120, 140],
  )
  assert.notEqual(q.clips[0].sequence, p.clips[0].sequence)
  assert.equal(q.clips[0].sequence, q.clips[1].sequence)
  assert.deepEqual(
    q.clips.map((c) => [c.start, c.offset, c.len, c.muted]),
    [
      [0, 11, 89, false],
      [150, 30, 110, true],
    ],
  )
  assert.deepEqual(q.sequences[0].markers, [17, 119])
  assert.deepEqual(q.markers, [45, 233])
  assert.deepEqual(
    q.sequences[0].clips.map((c) => [c.lane, c.start, c.offset, c.len, c.muted]),
    [
      ['V1', 0, 4, 60, false],
      ['V1', 75, 15, 45, false],
      ['A1', 18, 0, 90, false],
    ],
  )
  assert.throws(() => interchange(p, 'edl'), /중첩/)
  const round = importCuts(interchange(q, 'otio'), 'otio', q)
  assert.equal(round.sequences.length, 2)
})
test('independently edited contents do not silently relink under the old alias', () => {
  const p = setup(),
    root = JSON.parse(interchange(p, 'otio'))
  const second = root.tracks.children[0].children[2]
  const stack = second.children[0].children[0]
  stack.markers[0].marked_range.start_time.value = 11
  delete second.source_range
  const q = importCuts(JSON.stringify(root), 'otio', p)
  assert.notEqual(q.clips[0].sequence, q.clips[1].sequence)
  assert.equal(q.sequences.length, 4)
  assert.equal(q.clips[1].len, 140)
  assert.deepEqual(
    q.sequences.filter((s) => s.name === '테이크').map((s) => s.markers[0]),
    [17, 11],
  )
  delete second.metadata
  delete root.tracks.children[0].children[0].metadata
  assert.equal(importCuts(JSON.stringify(root), 'otio', p).sequences.length, 4)
})
test('nested foreign edits with out-of-range trims, unsupported transforms and excessive nesting fail cleanly', () => {
  const p = setup()
  const mutate = (fn) => {
    const root = JSON.parse(interchange(p, 'otio'))
    fn(root.tracks.children[0].children[0])
    assert.throws(() => importCuts(JSON.stringify(root), 'otio', p))
  }
  mutate((stack) => {
    stack.source_range.start_time.value = 90
  })
  mutate((stack) => {
    stack.effects = [{ OTIO_SCHEMA: 'LinearTimeWarp.1' }]
  })
  mutate((stack) => {
    stack.children[0].children[0].source_range.duration.rate = 24
  })
  mutate((stack) => {
    for (let i = 0; i < 10; i++)
      stack.children = [{ OTIO_SCHEMA: 'Track.1', kind: 'Video', children: [structuredClone(stack)] }]
  })
  p.sequences[0].clips[0].clock = { from: 150 }
  assert.throws(() => interchange(p, 'otio'), /속도/)
})
