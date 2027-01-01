import test from 'node:test'
import assert from 'node:assert/strict'
import { tapTempo, tempoPoints } from '../src/tempo.ts'
import { blank, clip } from '../src/model.ts'
import { parseCommands } from '../src/quick.ts'
import { plan } from '../src/commands.ts'
import { montage } from '../src/montage.ts'
test('tempo boundaries stay anchored at IN within half a frame of every absolute beat', () => {
  for (const bpm of [30, 89.5, 100, 110.7, 120, 127.66, 136, 222.1, 300]) {
    for (const beats of [1, 2, 4, 8, 16]) {
      const period = (1800 * beats) / bpm
      const a = 231,
        b = a + Math.round(160 * period)
      const points = tempoPoints({ a, b }, { bpm, beats })
      assert.equal(points.length, 161)
      for (let i = 0; i < points.length; i++) assert.ok(Math.abs(points[i] - (a + i * period)) <= 0.500001)
    }
  }
})
test('only a short tail merges, exact half stays and invalid tempo or excessive cuts are rejected', () => {
  const grid = { bpm: 120, beats: 4 }
  assert.deepEqual(tempoPoints({ a: 0, b: 149 }, grid), [0, 60, 149])
  assert.deepEqual(tempoPoints({ a: 0, b: 149 }, { ...grid, mergeTail: false }), [0, 60, 120, 149])
  assert.deepEqual(tempoPoints({ a: 0, b: 150 }, grid), [0, 60, 120, 150])
  assert.deepEqual(tempoPoints({ a: 99, b: 100 }, grid), [99, 100])
  assert.throws(() => tempoPoints({ a: 0, b: 13000 }, grid), /200/)
  for (const bad of [{ beats: 0 }, { beats: 5 }, { bpm: 0 }, { bpm: 301 }, { bpm: NaN }]) {
    assert.throws(() => tempoPoints({ a: 0, b: 120 }, { ...grid, ...bad }))
  }
})
test('tap tempo restarts after a pause, skips bounce and rejects one late hit', () => {
  let taps = [],
    result
  for (const t of [0, 500, 525, 1000, 1550, 2050, 2550, 3050]) {
    result = tapTempo(taps, t)
    taps = result.taps
  }
  assert.equal(taps.length, 7)
  assert.equal(result.bpm, 120)
  assert.deepEqual(tapTempo(taps, 6000), { taps: [6000] })
})
test('tempo montage ignores off-grid markers while keeping them and only saves applied starts on request', () => {
  const a = { id: 'a', kind: 'video', name: 'A.mp4', hasSound: true, frames: 300 }
  const p = { ...blank(), assets: [a], clips: [clip(a, 0)], markers: [9, 60, 119] }
  const op = {
    type: 'montage',
    lane: 'V2',
    sources: [{ asset: 'a' }],
    tempo: { bpm: 120, beats: 4, mark: true },
    repeat: true,
  }
  assert.deepEqual(plan(p, [op]).project.markers, [0, 9, 60, 119, 120, 180, 240])
  assert.deepEqual(montage(p, { ...op, repeat: false }).project.markers, [0, 9, 60, 119])
  assert.deepEqual(
    parseCommands(p, '', 0, 'V2 120BPM 4박 반복 배치 A.mp4')
      .project.clips.slice(1)
      .map((c) => c.start),
    [0, 60, 120, 180, 240],
  )
  assert.deepEqual(p.markers, [9, 60, 119])
})
