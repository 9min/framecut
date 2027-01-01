import test from 'node:test'
import assert from 'node:assert/strict'
import { markerBatch } from '../src/marker-edits.ts'
import { edit, blank, clip } from '../src/model.ts'
import { operation, plan } from '../src/commands.ts'
import { parseCommands } from '../src/quick.ts'
import { viewRequest } from '../src/view-commands.ts'
const points = [0, 5, 10, 15, 20, 25, 30]
const change = (mode, target) => ({ type: 'editMarkers', mode, target })
const target = { first: 5, last: 20 }
test('marker shifts include both ends and reject collisions and clipped edges atomically', () => {
  const shift = (frames) => markerBatch(points, 30, change({ kind: 'shift', frames }, target))
  assert.deepEqual(shift(1).markers, [0, 6, 11, 16, 21, 25, 30])
  assert.deepEqual(shift(-1).markers, [0, 4, 9, 14, 19, 25, 30])
  assert.deepEqual(shift(6).markers, [0, 11, 16, 21, 25, 26, 30])
  for (const n of [0, 5, 10, -5, 11, -6, 0.4, NaN]) assert.throws(() => shift(n))
  assert.deepEqual(points, [0, 5, 10, 15, 20, 25, 30])
})
test('reduce an interval with protected end and delete as a single proposal', () => {
  const p = { ...blank(), markers: points, clips: [clip(undefined, 0)] }
  const thin = change({ kind: 'thin', every: 2 }, target)
  const { changes, project: q } = plan(p, [operation.parse(thin)])
  assert.deepEqual(q.markers, [0, 5, 15, 20, 25, 30])
  assert.match(changes[0], /4개.*1개 삭제/)
  assert.equal(q.clips, p.clips)
  assert.deepEqual(edit(p, change({ ...thin.mode, keepLast: false }, target)).markers, [0, 5, 15, 25, 30])
  assert.deepEqual(edit(p, change({ kind: 'remove' }, target)).markers, [0, 25, 30])
  assert.deepEqual(viewRequest('마커 목록 열기'), { type: 'open_panel', name: 'markerList' })
  const prompt = (s) => parseCommands(p, '', 0, s).project.markers
  assert.deepEqual(prompt('전체 마커 2개마다 남기기'), [0, 10, 20, 30])
  assert.deepEqual(prompt('전체 마커 +4프레임 이동'), [4, 9, 14, 19, 24, 29, 34])
  assert.deepEqual(prompt('전체 마커 삭제'), [])
  assert.equal(p.markers, points)
  assert.throws(() => edit(p, change({ kind: 'thin', every: 1 })))
  assert.throws(() => edit(p, change({ kind: 'remove' }, { first: 14, last: 10 })))
  assert.throws(() => edit(p, change({ kind: 'remove' }, { first: 39, last: 45 })))
})
test('batch edits stay in their own nested sequence and work without a spread call', () => {
  const asset = {
    id: 'test',
    name: 'vid.mp4',
    kind: 'video',
    width: 640,
    height: 360,
    hasSound: false,
    frames: 600000,
  }
  const p = { ...blank(), markers: [2, 6], assets: [asset], clips: [clip(asset, 0)] }
  const nested = edit(p, { type: 'nest', ids: [p.clips[0].id] })
  const child = edit(nested, { type: 'openSequence', id: nested.clips[0].id })
  const marked = { ...child, markers: Array.from({ length: 150001 }, (_, i) => i * 3) }
  const plan = edit(marked, change({ kind: 'thin', every: 3 }))
  const closed = edit(plan, { type: 'closeSequence' })
  assert.deepEqual(closed.markers, [2, 6])
  assert.equal(closed.sequences[0].markers.length, 50001)
})
