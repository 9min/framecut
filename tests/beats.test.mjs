import test from 'node:test'
import assert from 'node:assert/strict'
import { BeatFinder, beatMarkers } from '../src/beats.ts'
import { analysisRequest } from '../src/analyze.ts'
import { schemas } from '../src/commands.ts'
import { SR, SPF } from '../src/primitives.ts'

const analysis = schemas.editor_analyze.shape.analysis
function signal(beats, steady = 0) {
  const sound = new Float32Array(SR * 2 * 4)
  for (let i = 0; i < sound.length / 2; i++)
    sound[2 * i] = sound[2 * i + 1] = Math.sin((2 * Math.PI * 220 * i) / SR) * steady
  for (const [frame, amplitude] of beats) {
    for (let i = 0; i < 2400; i++) {
      const burst = amplitude * Math.sin((2 * Math.PI * 680 * i) / SR) * (1 - i / 2400)
      sound[2 * (frame * SPF + i)] += burst
      sound[2 * (frame * SPF + i) + 1] -= burst
    }
  }
  return sound
}
function scan(samples, chunk = samples.length) {
  const detector = new BeatFinder()
  for (let i = 0; i < samples.length; i += chunk) detector.push(samples.subarray(i, i + chunk))
  return detector
}
test('transients survive opposite channels, a sustained tone, odd-sized decoder chunks and frame rounding', () => {
  const sound = signal(
    [
      [0, 1],
      [9, 0.85],
      [30, 0.9],
      [49, 0.7],
      [77, 1],
      [118, 0.6],
    ],
    0.06,
  )
  for (const size of [sound.length, 742, 8190]) {
    const finder = scan(sound, size)
    assert.deepEqual(finder.positions(600, 120), [600, 609, 630, 649, 677, 718])
    assert.deepEqual(finder.positions(600, 120, { every: 2 }), [600, 630, 677])
    assert.deepEqual(finder.positions(600, 77, { every: 4 }), [600])
  }
})
test('low sensitivity excludes quiet events and the strongest hit wins within a frame gap', () => {
  const detector = scan(
    signal([
      [18, 0.4],
      [21, 0.9],
      [60, 0.1],
      [92, 1],
    ]),
  )
  assert.deepEqual(detector.positions(0, 120), [21, 92])
  assert.deepEqual(detector.positions(0, 120, { sensitivity: 95 }), [21, 60, 92])
  assert.deepEqual(detector.positions(0, 120, { sensitivity: 95, minimumFrames: 3 }), [18, 21, 60, 92])
})
test('silence, steady tones, non-finite audio and duplicate marker proposals', () => {
  for (const gain of [0, 0.4]) assert.deepEqual(scan(signal([], gain)).positions(0, 120), [])
  assert.throws(() => scan(new Float32Array([NaN, 0])).positions(0, 3))
  assert.deepEqual(beatMarkers([20, 35, 51], [35]), [
    { type: 'marker', frame: 20 },
    { type: 'marker', frame: 51 },
  ])
  assert.throws(() => beatMarkers([], []))
  assert.throws(() => beatMarkers([45], [45]))
  assert.throws(() =>
    beatMarkers(
      Array.from({ length: 201 }, (_, i) => i),
      [],
    ),
  )
})
test('chat and MCP request an explicit interval, ignore negation and reject invalid options', () => {
  for (const [text, every] of [
    ['박자 마커', 1],
    ['강세 2개마다 마커', 2],
    ['음악 박자 4개마다 마커', 4],
  ]) {
    const a = analysisRequest(text)
    assert.deepEqual(a, { type: 'beats', every })
    assert.equal(analysis.safeParse(a).success, true)
  }
  assert.equal(analysisRequest('박자 마커 넣지 마'), undefined)
  for (const bad of [{ every: 3 }, { minimumFrames: 1 }, { sensitivity: 101 }, { every: '4' }])
    assert.ok(!analysis.safeParse({ type: 'beats', ...bad }).success)
})
