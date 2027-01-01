import assert from 'node:assert/strict'
import test from 'node:test'
import { demo, edit, validate } from '../src/model.ts'
import { parseCommands } from '../src/quick.ts'
import { plan } from '../src/commands.ts'
import { pose } from '../src/motion.ts'
test('paste visible keyframes only, preserve timing, handle one-frame targets and atomic failure', () => {
  const p = demo([])
  const source = p.clips[5],
    a = p.clips[0],
    b = p.clips[1]
  source.offset = 3
  source.len = 153
  source.brightness = 123
  source.grade = { matte: 'ellipse' }
  a.offset = 10
  b.len = 1
  validate(p)
  const cmd = {
    type: 'pasteAttributes',
    sourceId: source.id,
    ids: [a.id, b.id],
    fields: ['motion', 'color', 'grade'],
  }
  const next = plan(p, [cmd]).project
  const [x, y] = next.clips
  assert.equal(x.start, a.start)
  assert.equal(x.len, a.len)
  assert.equal(x.offset, a.offset)
  assert.equal(x.asset, a.asset)
  assert.equal(x.brightness, 123)
  assert.equal(y.grade.matte, 'ellipse')
  assert.equal(y.motion.length, 1)
  assert.equal(pose(x, x.start).scale, pose(source, source.start).scale)
  assert.equal(pose(x, x.start + x.len - 1).opacity, pose(source, source.start + source.len - 1).opacity)
  assert.equal(a.motion, undefined)
  const parsed = parseCommands(p, a.id, 0, '6번 영상 모션 붙여넣기', [a.id, b.id])
  assert.deepEqual(parsed.project.clips[0].motion, x.motion)
  assert.equal(parsed.project.clips[0].brightness, a.brightness)
  assert.throws(() => plan(p, [{ ...cmd, snapshot: source }]))
  assert.throws(() => edit({ ...p, locks: { V1: true } }, cmd), /잠겨/)
  assert.throws(() => plan(p, [{ ...cmd, ids: [b.id, 'unknown'] }]))
})
test('copy audio gain and fades in proportion to target length, keep words when styling titles', () => {
  const p = demo([])
  const [from, to] = p.clips
  for (const a of p.assets.slice(0, 2)) a.hasSound = true
  from.gain = -9
  from.fadeIn = { a: 0, b: 87 }
  from.fadeOut = { a: 116, b: 174 }
  to.offset = 16
  const [title, other] = p.clips.slice(-2)
  title.size = 90
  const q = plan(p, [
    { type: 'pasteAttributes', sourceId: from.id, ids: [to.id], fields: ['audio', 'fades'] },
    { type: 'pasteAttributes', sourceId: title.id, ids: [other.id], fields: ['title'] },
  ]).project
  assert.equal(q.clips[1].gain, -9)
  assert.deepEqual(q.clips[1].fadeIn, { a: 16, b: 78 })
  assert.deepEqual(q.clips[1].fadeOut, { a: 99, b: 140 })
  assert.equal(q.clips.at(-1).text, other.text)
  assert.equal(q.clips.at(-1).size, 90)
})
