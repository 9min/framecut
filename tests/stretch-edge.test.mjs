import assert from 'node:assert/strict'
import test from 'node:test'
import { blank, clip, edit, validate } from '../src/model.ts'
import { stretchAction, stretchBounds, stretchGhost } from '../src/stretch-edge.ts'
import { plan } from '../src/commands.ts'
import { parseCommands } from '../src/quick.ts'
const v = { name: 'Source.mp4', id: 'a', kind: 'video', frames: 300, hasSound: true }
const c = { ...clip(v, 120), offset: 30, len: 120 }
const other = clip(v, 300)
const p = validate({ ...blank(), assets: [v], clips: [c, other] })
test('drag previews use the original source extent and respect fixed edges and neighbouring clips', () => {
  for (const edge of ['left', 'right']) {
    const s = stretchBounds(p, c, edge)
    assert.equal(s.min, 30)
    assert.equal(s.max, edge === 'left' ? 240 : 180)
    for (const frames of [30, 73, 119, 137, s.max]) {
      const preview = stretchGhost(c, s, frames)
      const result = edit(p, stretchAction(c, s, frames))
      const applied = result.clips[0]
      assert.deepEqual(preview.clock, applied.clock)
      assert.equal(applied.clock.lo, 30)
      assert.equal(applied.clock.hi, 150)
      assert.equal(applied.start, edge === 'left' ? 240 - frames : 120)
      assert.equal(preview.start, applied.start)
      assert.equal(result.clips[1].start, 300)
    }
    assert.throws(() => edit(p, stretchAction(c, s, s.max + 1)))
  }
  const command = parseCommands(p, c.id, 0, '끝 고정 길이 맞추기 97프레임').project
  assert.equal(command.clips[0].start, 143)
  assert.equal(command.clips[1].start, 300)
  assert.equal(parseCommands(p, c.id, 0, '시작 고정 길이 맞추기 3초').project.clips[1].start, 300)
  const op = { type: 'fitDuration', id: c.id, frames: 69, anchor: 'end' }
  assert.match(plan(p, [op]).changes[0], /끝 고정/)
  assert.throws(() => plan(p, [{ ...op, ripple: true }]))
  assert.throws(() => plan(p, [{ ...op, anchor: 'other' }]))
})
test('stretch a separated A/V pair against the tighter boundary, rejecting a locked channel', () => {
  const audio = { ...c, id: 'audio', lane: 'A1', group: 'g' }
  const video = { ...c, id: 'video', muted: true, group: 'g' }
  const q = validate({
    ...p,
    clips: [video, audio, other, { ...clip(v, 0, 'A1'), len: 90 }, clip(v, 255, 'A1')],
  })
  const s = stretchBounds(q, video, 'left')
  assert.equal(s.max, 150)
  assert.equal(stretchBounds(q, audio, 'right').max, 135)
  const x = edit(q, stretchAction(video, s, 147))
  assert.deepEqual(
    x.clips.slice(0, 2).map((c) => [c.start, c.len]),
    [
      [93, 147],
      [93, 147],
    ],
  )
  assert.throws(() => stretchBounds({ ...q, locks: { A1: true } }, video, 'left'))
  assert.throws(() => stretchBounds({ ...q, clips: q.clips.slice(0, 1) }, video, 'right'))
  assert.throws(() => stretchBounds({ ...q, assets: [{ ...v, kind: 'image' }] }, video, 'right'))
})
