import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, duration, edit, stop } from '../src/model.ts'
import { jumpFrame, markRange } from '../src/navigate.ts'
import { timelineIndex } from '../src/frame-index.ts'
import { transport } from '../src/commands.ts'
import { viewRequest } from '../src/view-commands.ts'

test('neighbors agree with all edit boundaries for every frame including holes and marker ties', () => {
  const p = blank()
  p.clips = ['V1', 'V2', 'A1', 'T1']
    .flatMap((lane, i) =>
      Array.from({ length: 21 }, (_, k) => ({
        ...clip(undefined, k * (10 + i) + i, lane),
        len: k % 2 ? 10 + i : 7,
      })),
    )
    .reverse()
  const end = duration(p)
  p.markers = [end + 15, 25, 33, 0, 11, end, 20, 21, 54, 54]
  const all = [0, end, ...p.markers, ...p.clips.flatMap((c) => [c.start, stop(c)])]
    .filter((x) => x <= end)
    .sort((a, b) => a - b)
  for (let i = 0; i <= end; i++) {
    assert.equal(jumpFrame(p, i, 'previousPoint'), all.findLast((x) => x < i) ?? 0)
    assert.equal(jumpFrame(p, i, 'nextPoint'), all.find((x) => x > i) ?? end)
  }
  assert.equal(jumpFrame(p, 21, 'previousMarker'), 20)
  assert.equal(jumpFrame(p, 21, 'nextMarker'), 25)
  assert.throws(() => jumpFrame(p, end, 'nextMarker'))
  assert.throws(() => jumpFrame(p, 0, 'previousMarker'))
  assert.equal(jumpFrame(p, 0, 'out', { b: end }), end)
  assert.throws(() => jumpFrame(p, 0, 'in', { b: 21 }))
  assert.throws(() => jumpFrame(p, 0, 'out', { b: end + 1 }))
  assert.equal(jumpFrame(blank(), 0, 'nextPoint'), 0)
})
test('a repeated jump on a 9000-cut index reads a logarithmic number of clip starts', () => {
  const p = blank()
  let reads = 0
  p.clips = ['V3', 'V2', 'V1', 'A1', 'T1'].flatMap((lane, i) =>
    Array.from({ length: 1800 }, (_, k) => ({
      lane,
      get start() {
        reads++
        return k * 60 + i
      },
      len: 58,
    })),
  )
  const index = timelineIndex(p.clips)
  reads = 0
  assert.equal(jumpFrame(p, 54004, 'previousPoint'), 54003)
  assert.equal(jumpFrame(p, 54004, 'nextPoint'), 54058)
  assert.ok(reads < 170, String(reads))
  assert.equal(timelineIndex(p.clips), index)
})
test('mark visible clip and grouped span without changing cuts, selection or track locks', () => {
  const p = blank()
  const asset = { id: 'a', kind: 'video', frames: 200, hasSound: true }
  const a = { ...clip(asset, 0), group: 'pair' },
    b = { ...clip(asset, 240, 'A1'), group: 'pair' }
  const top = { ...clip(asset, 70, 'V2'), len: 31 }
  p.clips = [b, top, a]
  p.locks.V2 = true
  assert.deepEqual(markRange(p, 70, 'clip', [a.id]), { a: 70, b: 101 })
  assert.deepEqual(markRange(p, 101, 'clip', [top.id]), { a: 0, b: 200 })
  assert.deepEqual(markRange({ ...p, muted: { V2: true } }, 99, 'clip', []), { a: 0, b: 200 })
  assert.deepEqual(markRange({ ...p, clips: [a, { ...top, adjustment: true }] }, 88, 'clip', []), {
    a: 0,
    b: 200,
  })
  assert.deepEqual(markRange(p, 42, 'selection', [a.id]), { a: 0, b: 440 })
  assert.throws(() => markRange(p, 220, 'clip', [a.id]))
  assert.throws(() => markRange(p, 70, 'selection', []))
  const modified = edit({ ...p, assets: [asset] }, { type: 'change', id: a.id, patch: { len: 172 } })
  assert.equal(jumpFrame(modified, 115, 'nextPoint'), 172)
  assert.equal(jumpFrame(p, 115, 'nextPoint'), 200)
})
test('typed transport and Korean navigation', () => {
  for (const [text, to] of [
    ['다음 마커로 이동', 'nextMarker'],
    ['이전 편집점', 'previousPoint'],
    ['구간 시작으로 이동', 'in'],
    ['OUT 지점으로 이동', 'out'],
  ])
    assert.deepEqual(transport.parse(viewRequest(text)), { type: 'jump', to })
  assert.deepEqual(transport.parse(viewRequest('현재 컷으로 구간 설정')), {
    type: 'mark_range',
    source: 'clip',
  })
  assert.deepEqual(transport.parse(viewRequest('선택한 클립으로 구간 지정')), {
    type: 'mark_range',
    source: 'selection',
  })
})
