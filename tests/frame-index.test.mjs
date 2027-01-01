import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit, stop, validate, duration } from '../src/model.ts'
import { isAudio } from '../src/tracks.ts'
import { seams } from '../src/transitions.ts'
import { timelineIndex, frameCandidates, assetIndex } from '../src/frame-index.ts'

function project() {
  const p = blank()
  const a = { id: 's', name: '방송', kind: 'video', width: 1280, height: 720, hasSound: true, frames: 3000 }
  p.assets = [a]
  p.tracks = { order: ['V2', 'V1', 'A1'], names: {} }
  for (const lane of ['V1', 'V2', 'T1', 'A1']) {
    for (let i = 0; i < 60; i++) {
      const first = clip(lane === 'T1' ? undefined : a, i * 20, lane)
      first.len = i % 6 === 4 ? 14 : 20
      if (i % 9 === 7) first.disabled = true
      if (i % 6 === 1 && lane.startsWith('V')) {
        const last = p.clips.at(-1)
        last.exit = { kind: 'wipe', frames: i % 12 === 1 ? 9 : 8, target: first.id }
      }
      p.clips.push(first)
    }
  }
  p.clips.reverse()
  return validate(p)
}

test('every seek returns the same visible clips and transition handles including gaps, disabled and muted rows', () => {
  const p = project()
  const index = timelineIndex(p.clips)
  assert.equal(index.length, duration(p))
  for (const f of Array.from({ length: 1202 }, (_, i) => i)) {
    const doc = f % 3 === 0 ? { ...p, muted: { V2: true, T1: true } } : p
    const input = frameCandidates(index, f)
    const ids = (clips) =>
      clips
        .filter((c) => !c.disabled && !isAudio(c.lane) && !doc.muted[c.lane] && c.start <= f && stop(c) > f)
        .map((c) => c.id)
        .sort()
    assert.deepEqual(ids(input), ids(doc.clips))
    assert.deepEqual(seams(doc, f, f + 1, input), seams(doc, f, f + 1))
    assert.ok(input.length <= 5)
  }
})
test('undo, immutable edits and reused names never alias a previous index', () => {
  const p = project()
  const index = timelineIndex(p.clips)
  const x = frameCandidates(index, 35).find((c) => c.lane === 'V1' && c.start <= 35 && stop(c) > 35)
  const q = edit(p, { type: 'split', id: x.id, frame: 34 })
  assert.notEqual(index, timelineIndex(q.clips))
  assert.notEqual(
    frameCandidates(timelineIndex(q.clips), 35).find((c) => c.lane === 'V1' && c.start <= 35 && stop(c) > 35)
      .id,
    x.id,
  )
  assert.equal(timelineIndex(p.clips), index)
  const original = assetIndex(p.assets)
  const newer = assetIndex([{ ...p.assets[0], frames: 60 }])
  assert.equal(original.get('s').frames, 3000)
  assert.equal(newer.get('s').frames, 60)
  assert.equal(assetIndex(p.assets), original)
})
