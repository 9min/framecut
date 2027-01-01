import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit, validate, duration } from '../src/model.ts'
import { fitSource } from '../src/fit-source.ts'
import { plan } from '../src/commands.ts'
import { parseCommands } from '../src/quick.ts'
import { pictureTime, checkClock } from '../src/retime.ts'
import { matchSource, sourceUses } from '../src/match.ts'
const v = { id: 'a', name: 'A.mp4', hasSound: true, kind: 'video', frames: 300 }
const b = { ...v, id: 'b', name: 'B.mp4' }
const p = validate({ ...blank(), assets: [v, b], clips: [clip(v, 0)] })
const source = { a: 30, b: 150 }
const place = {
  type: 'place',
  mode: 'overwrite',
  asset: b.id,
  offset: 30,
  len: 120,
  frame: 60,
  lane: 'V1',
  audio: 'A1',
}
test('three point alignments preserve the chosen edge without changing media speed', () => {
  for (const [method, start, offset, len] of [
    ['sourceIn', 60, 30, 90],
    ['sourceOut', 60, 60, 90],
    ['timelineIn', 60, 30, 120],
    ['timelineOut', 30, 30, 120],
  ]) {
    const fit = { method, end: 150 }
    assert.deepEqual(fitSource(b, source, 60, fit), { start, offset, len })
    const result = plan(p, [{ ...place, fit }])
    const placed = result.project.clips.filter((c) => c.asset === 'b')
    assert.equal(placed.length, 2)
    assert.ok(placed.every((c) => c.start === start && c.offset === offset && c.len === len && !c.clock))
    assert.ok(placed[0].group && placed[0].group === placed[1].group)
  }
  assert.deepEqual(fitSource(b, source, 60, { method: 'sourceOut', end: 210 }), {
    start: 60,
    offset: 0,
    len: 150,
  })
  assert.deepEqual(
    fitSource({ ...b, kind: 'image', frames: 30 }, { a: 0, b: 30 }, 0, { method: 'sourceIn', end: 240 }),
    { start: 0, offset: 0, len: 240 },
  )
})
test('exact speed fit shares timing with the linked audio, survives trimming, cuts, match and reload', () => {
  const op = { ...place, fit: { method: 'speed', end: 150, preservePitch: true } }
  const saved = plan(p, [op])
  const r = validate(JSON.parse(JSON.stringify(saved.project)))
  const [video, audio] = r.clips.filter((c) => c.asset === 'b')
  assert.deepEqual(video.clock, audio.clock)
  assert.ok(video.clock.preservePitch && video.muted && !audio.muted)
  assert.deepEqual([video.offset, video.len, video.clock.lo, video.clock.hi], [0, 90, 30, 150])
  assert.equal(pictureTime(video, 90), 150)
  for (let f = 60; f < 150; f++) {
    const sourceFrame = Math.floor(30 + ((f - 60) * 4) / 3 + 1e-7)
    assert.equal(matchSource(r, f, video.id).match.sourceFrame, sourceFrame)
    assert.ok(sourceUses(r, b.id, sourceFrame).some((s) => s.clipId === video.id && s.a <= f && s.b > f))
  }
  const split = edit(r, { type: 'split', id: video.id, frame: 97 })
  const after = split.clips.find((c) => c.start === 97 && c.lane === 'V1')
  assert.equal(pictureTime(after, after.offset), pictureTime(video, 37))
  const altered = { ...video, clock: { ...video.clock, from: 133.33, to: 133.33 } }
  assert.throws(() => checkClock(altered, 300))
  const inserted = plan(p, [{ ...op, mode: 'insert' }])
  assert.equal(duration(inserted.project), 390)
  const chat = parseCommands(p, '', 1, 'B.mp4 1초부터 5초까지 V1+A1 덮어쓰기 2초~5초 속도 맞춤 음높이 유지')
  assert.deepEqual(chat.project.clips[0].clock, video.clock)
  assert.match(chat.changes[0], /133.3333% · 음높이 유지/)
})
test('reject impossible ranges, mismatched sources, locks and invalid speed without mutating the timeline', () => {
  const orig = JSON.stringify(p)
  for (const [method, start, end, offset, len] of [
    ['sourceOut', 10, 200, 30, 120],
    ['sourceIn', 0, 200, 180, 120],
    ['timelineOut', 10, 110, 30, 120],
    ['speed', 60, 61, 30, 120],
    ['speed', 60, 160, 30, 20],
    ['speed', 60, 60, 30, 120],
    ['speed', 60, 180, 250, 60],
    ['speed', 180, 301, 30, 120],
  ]) {
    assert.throws(() => plan(p, [{ ...place, frame: start, offset, len, fit: { method, end } }]))
  }
  const fit = { method: 'speed', end: 150 }
  assert.throws(() => plan(p, [{ ...place, mode: 'add', fit }]))
  assert.throws(() => plan(p, [{ ...place, audio: 'off', fit: { ...fit, preservePitch: true } }]))
  assert.throws(() => plan({ ...p, locks: { A1: true } }, [{ ...place, fit }]))
  assert.equal(JSON.stringify(p), orig)
})
