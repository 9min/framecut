import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit, duration, validate } from '../src/model.ts'
import { expansion } from '../src/expand-sequence.ts'
import { parseCommands } from '../src/quick.ts'
import { plan } from '../src/commands.ts'
import { layout } from '../src/tracks.ts'
import { flat } from '../src/mixer.ts'
import { volumeDb } from '../src/volume.ts'
import { fadeLevel } from '../src/fades.ts'

function demo() {
  let p = blank()
  const a = { id: 'a', name: 'A', kind: 'video', frames: 300, width: 1280, height: 720, hasSound: true }
  const b = { ...a, id: 'b', name: 'B' }
  p.assets = [a, b]
  const left = { ...clip(a, 20), len: 60, offset: 10, group: 'a-pair' }
  const right = { ...clip(b, 80), len: 90, offset: 25 }
  const sound = { ...clip(a, 20, 'A1'), len: 150, offset: 12, group: 'a-pair', gain: -6 }
  const title = { ...clip(undefined, 24, 'T1'), len: 45, text: '소개' }
  p.clips = [left, right, sound, title]
  p = edit(p, { type: 'transition', id: left.id, kind: 'dissolve', frames: 12 })
  return edit(p, { type: 'nest', name: '제목', ids: p.clips.map((c) => c.id) })
}
const unpack = (p, id = p.clips[0].id) => edit(p, { type: 'expandSequence', id })
test('expand a trimmed reference into video, title and sound without aliasing groups or transitions', () => {
  const p = demo(),
    c = p.clips[0]
  const trimmed = edit(p, { type: 'change', id: c.id, patch: { start: 30, len: 110, offset: 10 } })
  const q = edit(trimmed, { type: 'placeSequence', sequence: c.sequence, lane: 'V1', frame: 160 })
  const text = JSON.stringify(q)
  const preview = plan(q, [{ type: 'expandSequence', id: c.id }])
  assert.match(preview.changes[0], /시퀀스 펼치기 · 제목 · 4개 클립/)
  const r = preview.project
  assert.equal(JSON.stringify(q), text)
  assert.deepEqual(r.sequences, q.sequences)
  assert.deepEqual(r.clips[4], q.clips[1])
  assert.equal(duration(r), duration(q))
  assert.deepEqual(
    r.clips.slice(0, 4).map((x) => [x.lane, x.start, x.offset, x.len]),
    [
      ['V1', 30, 20, 50],
      ['V1', 80, 25, 60],
      ['A1', 30, 22, 110],
      ['T1', 30, 6, 39],
    ],
  )
  assert.equal(r.clips[0].exit.target, r.clips[1].id)
  assert.equal(r.clips[0].group, r.clips[2].group)
  assert.notEqual(r.clips[0].group, 'a-pair')
  assert.ok(!r.clips.some((x) => q.sequences[0].clips.some((y) => y.id === x.id)))
  assert.equal(parseCommands(q, c.id, 30, '시퀀스 펼치기').project.clips.length, 5)
  assert.equal(parseCommands(q, c.id, 30, '중첩 풀기').project.clips.length, 5)
  const inner = edit(p, { type: 'nest', ids: [c.id], name: '바깥' })
  const one = unpack(inner)
  assert.equal(one.clips.length, 1)
  assert.equal(one.clips[0].sequence, c.sequence)
  assert.equal(unpack(one).clips.length, 4)
})
test('bounds, transition handles, stacking, locks and target overlap are checked before edits', () => {
  const p = demo(),
    c = p.clips[0]
  const before = JSON.stringify(p)
  const patch = (patch) => edit(p, { type: 'change', id: c.id, patch })
  for (const mod of [{ opacity: 70 }, { x: 1 }, { brightness: 90 }])
    assert.throws(() => unpack(patch(mod)), /초기화/)
  assert.throws(() => unpack({ ...p, locks: { A1: true } }), /A1/)
  assert.throws(() => unpack(patch({ offset: 59, len: 85 })), /영상 전환/)
  const first = unpack(patch({ len: 45 }))
  assert.equal(first.clips[0].exit, undefined)
  assert.throws(
    () => unpack({ ...p, clips: [c, { ...clip(p.assets[0], 28, 'A1'), len: 6 }] }),
    /A1.*다른 클립/,
  )
  assert.throws(() => unpack({ ...p, clips: [c, { ...clip(p.assets[0], 28, 'V2'), len: 6 }] }), /합성 순서/)
  const adjusted = edit(p, { type: 'openSequence', id: c.id })
  const addLayer = edit(adjusted, { type: 'adjustment', a: 0, b: 120, preset: 'mono' })
  const layered = edit(addLayer, { type: 'closeSequence' })
  const restored = unpack(layered)
  assert.ok(layout(restored).order.includes('V2'))
  assert.ok(restored.clips.some((x) => x.adjustment))
  assert.equal(JSON.stringify(p), before)
})
test('sequence gain, a visible fade and dB ramps combine at source time', () => {
  const p = demo(),
    c = p.clips[0]
  const q = plan(p, [
    { type: 'change', id: c.id, patch: { gain: -2 } },
    { type: 'fade', id: c.id, side: 'in', frames: 20 },
    {
      type: 'volume',
      id: c.id,
      points: [
        { frame: 20, db: 0 },
        { frame: 80, db: -7 },
        { frame: 166, db: -2 },
      ],
    },
  ]).project
  const r = unpack(q)
  for (const x of r.clips.filter((x) => x.asset)) {
    const src = q.sequences[0].clips.find((y) => y.lane === x.lane && y.asset === x.asset)
    assert.equal(x.gain, src.gain - 2)
    for (let t = 0; t < x.len; t += 0.25) {
      const orig = fadeLevel(q.clips[0], x.start - c.start + t) * fadeLevel(src, src.offset + t)
      const level = volumeDb(q.clips[0].volume, x.start - c.start + t) + volumeDb(src.volume, src.offset + t)
      assert.ok(Math.abs(volumeDb(x.volume, x.offset + t) - level) < 1e-8)
      assert.ok(Math.abs(fadeLevel(x, x.offset + t) - orig) < 1e-8)
    }
  }
  const level = { ...p, mixer: { V1: { ...flat, balance: 25 } } }
  assert.throws(() => unpack(level), /밸런스/)
  assert.equal(expansion(q, c.id).source.name, '제목')
  assert.equal(validate(r), r)
})

test('an inner grade may not spill onto an unrelated clip below a nested overlay', () => {
  const p = demo()
  const source = p.assets[0]
  const inner = { ...clip(source, 0, 'V2'), len: 30 }
  const outside = { ...clip(source, 0, 'V1'), len: 30 }
  const q = edit(
    { ...blank(), assets: [source], clips: [inner, outside] },
    { type: 'nest', name: '상단', ids: [inner.id] },
  )
  const ref = q.clips.find((x) => x.sequence)
  const open = edit(q, { type: 'openSequence', id: ref.id })
  const grade = edit(open, { type: 'adjustment', a: 0, b: 30, preset: 'mono' })
  const close = edit(grade, { type: 'closeSequence' })
  assert.throws(() => unpack(close, ref.id), /조정 레이어.*바깥 V1/)
  const shifted = edit(close, { type: 'change', id: outside.id, patch: { start: 30 } })
  assert.equal(unpack(shifted, ref.id).clips.length, 3)
})

test('transitions on a nested placement prevent unpacking while adjustment layers reject transitions', () => {
  const q = demo()
  const entry = q.clips[0]
  const before = { ...clip(q.assets[0], 0), len: entry.start }
  const p = validate({ ...q, clips: [before, entry] })
  const cross = { type: 'transition', id: before.id, kind: 'dissolve', frames: 5 }
  const joined = edit(p, cross)
  assert.equal(joined.clips[0].exit.target, entry.id)
  assert.throws(() => edit(joined, { type: 'expandSequence', id: entry.id }), /전환/)
  const withLayer = edit(
    { ...p, clips: [before] },
    { type: 'adjustment', a: entry.start, b: entry.start + 12, preset: 'mono' },
  )
  const empty = { ...before, lane: withLayer.clips[1].lane }
  assert.throws(() => edit({ ...withLayer, clips: [empty, withLayer.clips[1]] }, cross), /조정 레이어/)
})
