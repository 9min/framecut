import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit, validate } from '../src/model.ts'
import { plan } from '../src/commands.ts'
import { parseCommands } from '../src/quick.ts'
import { closeGaps, shiftPosition } from '../src/gaps.ts'
const all = { type: 'closeGaps' }
const asset = { id: 'a', kind: 'video', name: 'S', hasSound: true, frames: 300 }
const shot = (start, len, lane = 'V1') => ({ ...clip(asset, start, lane), len })
const fixture = () =>
  validate({ ...blank(), assets: [asset], clips: [shot(0, 30), shot(33, 60), shot(110, 30)] })
test('shared empty space respects tails, hidden clips, coincident annotations and nested spans', () => {
  const p = fixture()
  p.clips.push(shot(25, 7, 'A1'), { ...clip(undefined, 98, 'T1'), len: 4, text: 'l', disabled: true })
  p.muted.T1 = true
  p.markers = [7, 32, 33, 96, 99, 111]
  p.notes = [30, 32, 33, 93, 96, 98, 104, 123, 182].map((frame, i) => ({
    id: String(i),
    text: 'private',
    kind: 'color',
    done: false,
    frame,
    replies: [{ id: 'r' + i, text: 'review' }],
  }))
  const { project: q, gaps, removed, moved, change } = closeGaps(p, all)
  assert.equal(removed, 14)
  assert.equal(moved, 3)
  assert.deepEqual(
    gaps.map(({ a, b }) => [a, b]),
    [
      [32, 33],
      [93, 98],
      [102, 110],
    ],
  )
  assert.deepEqual(
    q.clips.map((c) => c.start),
    [0, 32, 96, 25, 92],
  )
  assert.deepEqual(q.markers, [7, 32, 92, 93, 97])
  assert.deepEqual(
    q.notes.map((n) => n.frame),
    [30, 32, 32, 92, 92, 92, 96, 109, 168],
  )
  assert.deepEqual(
    q.notes.filter((n) => n.displaced).map((n) => n.id),
    ['1', '3', '4', '6'],
  )
  assert.equal(q.notes[1].replies, p.notes[1].replies)
  assert.ok(!change.includes('private'))
  assert.equal(shiftPosition(gaps, 140), 126)
  assert.throws(() => closeGaps(q, all), /동시에/)
  const src = fixture()
  const nested = edit(src, { type: 'nest', ids: src.clips.slice(1).map((c) => c.id) })
  const result = closeGaps(nested, all)
  assert.equal(result.removed, 3)
  assert.equal(result.project.clips.at(-1).len, 107)
  assert.equal(result.project.sequences, nested.sequences)
})
test('targeted close retains other lanes and annotations and never pulls linked sound out of sync', () => {
  const p = fixture()
  const bed = shot(0, 180, 'A1')
  p.clips.push(bed)
  p.markers = [40]
  assert.throws(() => closeGaps(p, all))
  const op = { ...all, lanes: ['V1'] }
  const { project: q, removed } = closeGaps(p, op)
  assert.equal(q.clips.at(-1), bed)
  assert.deepEqual(q.markers, [40])
  assert.equal(removed, 20)
  p.clips[1].group = bed.group = 'pair'
  assert.throws(() => closeGaps(p, op), /그룹/)
  const blocked = fixture()
  assert.throws(() => closeGaps({ ...blocked, locks: { V1: true } }, all), /잠겨/)
  const synced = edit(blocked, { type: 'sync', lane: 'V1', mode: 'ripple', on: false })
  assert.throws(() => closeGaps(synced, all), /동기화/)
  assert.equal(closeGaps(synced, op).removed, 20)
  assert.equal(blocked.clips[1].start, 33)
  const pair = fixture()
  pair.clips[1].group = 'pair'
  pair.clips.push({ ...shot(33, 60, 'A1'), group: 'pair' })
  const next = closeGaps(pair, all).project
  assert.equal(next.clips[1].start, next.clips.at(-1).start)
})
test('filter by head, range or maximum length, preserve leading gap on request and preview through MCP', () => {
  const p = fixture()
  p.clips[0] = { ...p.clips[0], start: 7, len: 23 }
  assert.equal(closeGaps(p, all).removed, 27)
  assert.equal(closeGaps(p, { ...all, includeStart: false }).removed, 20)
  assert.equal(closeGaps(p, { ...all, frame: 93 }).removed, 17)
  assert.equal(closeGaps(p, { ...all, range: { a: 5, b: 94 } }).removed, 3)
  assert.equal(closeGaps(p, { ...all, range: { a: 30, b: 33 } }).removed, 3)
  assert.equal(closeGaps(p, { ...all, maxFrames: 3 }).removed, 3)
  for (const invalid of [
    { lanes: [] },
    { lanes: ['V2'] },
    { lanes: ['V1', 'V1'] },
    { maxFrames: 0 },
    { frame: 33 },
    { range: { a: 12, b: 10 } },
    { frame: 32, range: { a: 0, b: 100 } },
  ]) {
    assert.throws(() => closeGaps(p, { ...all, ...invalid }))
  }
  const quick = (text) => parseCommands(p, '', 32, text)
  assert.deepEqual(quick('현재 빈 구간 닫기').project, plan(p, [{ ...all, frame: 32 }]).project)
  assert.deepEqual(
    quick('V1 3프레임 이하 빈 구간 제거').project,
    plan(p, [{ ...all, lanes: ['V1'], maxFrames: 3 }]).project,
  )
  assert.match(quick('모든 빈 구간 닫기').changes[0], /3곳 · 27프레임/)
})
test('bulk close is stable over thousands of tiny gaps and preserves transition references', () => {
  const p = fixture()
  p.clips = Array.from({ length: 9000 }, (_, i) => shot(i * 31, 30))
  p.clips[1].start = 30
  const linked = edit(p, { type: 'transition', kind: 'dissolve', id: p.clips[0].id, frames: 10 })
  const { gaps, project: q } = closeGaps(linked, all)
  assert.equal(gaps.length, 8998)
  assert.equal(q.clips[0].exit.target, q.clips[1].id)
  assert.ok(q.clips.every((c, i) => c.start === 30 * i))
})
