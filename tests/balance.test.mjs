import test from 'node:test'
import assert from 'node:assert/strict'
import { clip, blank } from '../src/model.ts'
import { analysisRequest } from '../src/analyze.ts'
import { sampleSource, sampleBox, whiteBalance } from '../src/balance.ts'
import { gains } from '../src/tone.ts'
import { cpuColor } from '../src/color-pipeline.ts'

const point = { x: 50, y: 50, size: 20 }
function flat(r, g, b, alpha = 255) {
  const data = new Uint8ClampedArray(11 * 11 * 4)
  for (let i = 0; i < data.length; i += 4) data.set([r, g, b, alpha], i)
  return { width: 11, height: 11, data }
}
test('SDR neutral patch recovers gray within two 8-bit levels and does not touch alpha', () => {
  for (const values of [
    [159, 140, 111],
    [92, 110, 140],
    [144, 111, 139],
    [88, 88, 88],
  ]) {
    const pic = flat(...values)
    pic.data.set([0, 0, 0, 255], (11 * 5 + 5) * 4)
    const correction = whiteBalance(pic, point)
    assert.equal(correction.count, 8)
    assert.equal(correction.limited, false)
    cpuColor(pic.data, undefined, 0, 0, [], -1, 0, gains(correction))
    const rgb = pic.data.slice(0, 3)
    assert.ok(Math.max(...rgb) - Math.min(...rgb) <= 2, JSON.stringify({ values, rgb, correction }))
    assert.equal(pic.data[3], 255)
  }
})
test('coordinates and coverage are bounded, dark, clipped and transparent samples are rejected', () => {
  for (const p of [flat(3, 3, 3), flat(255, 255, 255), flat(253, 118, 112), flat(70, 90, 84, 0)])
    assert.throws(() => whiteBalance(p, point))
  const a = flat(130, 44, 12)
  assert.ok(whiteBalance(a, point).limited)
  const purple = whiteBalance(flat(144, 98, 139), point)
  assert.ok(purple.limited)
  assert.equal(purple.tint, -100)
  for (const m of [{ size: 0 }, { size: 21 }, { y: 101 }, { x: -1 }, { y: NaN }])
    assert.throws(() => whiteBalance(a, { ...point, ...m }))
  assert.deepEqual(sampleBox(a, { x: 100, y: 0, size: 20 }), { left: 9, top: 0, right: 11, bottom: 2 })
  assert.deepEqual(analysisRequest('화이트 밸런스 25%, 44.5% 5%'), {
    type: 'whiteBalance',
    x: 25,
    y: 44.5,
    size: 5,
  })
})
test('sample isolates the selected video, retaining masks and any underlying correction for adjustments', () => {
  const p = blank()
  const asset = { id: 'a', name: 'A.mp4', kind: 'video', frames: 300 }
  const video = { ...clip(asset, 0), grade: { look: 'x', pixelSize: 50 }, temperature: 51 }
  const layer = { ...clip(undefined, 0, 'V2'), len: 120, adjustment: true, tint: 7, brightness: 120 }
  const title = clip(undefined, 0, 'T1')
  p.assets = [asset]
  p.clips = [video, layer, title]
  const src = sampleSource(p, video, 1)
  assert.equal(src.clips.length, 1)
  assert.equal(src.clips[0].temperature, 0)
  assert.equal(src.clips[0].grade.look, undefined)
  assert.equal(src.clips[0].grade.pixelSize, 50)
  assert.equal(video.temperature, 51)
  assert.equal(video.grade.look, 'x')
  const lower = sampleSource(p, layer, 1)
  assert.equal(lower.clips.length, 2)
  assert.equal(lower.clips[0].temperature, 51)
  assert.equal(lower.clips[1].tint, 0)
  assert.equal(lower.clips[1].brightness, 100)
  assert.throws(() => sampleSource(p, layer, 120))
  assert.throws(() => sampleSource(p, title, 0))
  assert.throws(() => sampleSource({ ...p, locks: { V1: true } }, video, 0))
})
