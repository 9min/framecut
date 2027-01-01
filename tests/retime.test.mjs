import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, edit, clip } from '../src/model.ts'
import { plan } from '../src/commands.ts'
import { pictureTime } from '../src/retime.ts'
import { parseCommands } from '../src/quick.ts'
const raw = { kind: 'video', id: 'test', frames: 300, hasSound: true }
function sample() {
  const a = clip(raw, 0),
    b = clip(raw, 300)
  return { p: { ...blank(), assets: [raw], clips: [a, b] }, id: a.id }
}
test('timing preserves time source through edits; reject locked, invalid, overlap', () => {
  const { p, id } = sample()
  for (const from of [25, 50, 100, 125, 150, 200, 400]) {
    for (const reverse of [true, false]) {
      const q = plan(p, [{ type: 'speed', id, from, reverse }]).project
      const [c, b] = q.clips
      assert.equal(c.len, Math.round(30000 / from))
      assert.equal(b.start, c.len)
      assert.equal(pictureTime(c, 0), reverse ? 299 : 0)
      const r = edit(q, { type: 'split', id, frame: 62 })
      assert.equal(pictureTime(c, 62), pictureTime(r.clips[2], r.clips[2].offset))
      assert.equal(edit(q, { type: 'speed', id, from: 100 }).clips[0].len, 300)
    }
  }
  assert.throws(() => edit(p, { type: 'speed', id, from: 50, ripple: false }), /겹칩니다/)
  assert.throws(() => edit({ ...p, locks: { V1: true } }, { type: 'speed', id, from: 50 }), /잠겨/)
  assert.throws(() => edit(p, { type: 'speed', id, from: 0 }))
})
test('ramp and hold from local chat preview', () => {
  const { p, id } = sample()
  const q = parseCommands(p, id, 60, '속도 50%에서 150%').project
  assert.equal(pictureTime(q.clips[0], 150), 112.5)
  const r = parseCommands(q, id, 150, '정지 화면 2초').project
  assert.equal(r.clips[1].len, 60)
  assert.equal(r.clips[1].muted, true)
  assert.equal(r.clips[3].start, 360)
  assert.equal(pictureTime(r.clips[2], r.clips[2].offset), 112.5)
  assert.equal(pictureTime(r.clips[1], 59), 112.5)
  assert.equal(parseCommands(p, id, 100, '역재생').project.clips[0].clock.reverse, true)
})
