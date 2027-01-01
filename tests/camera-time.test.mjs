import assert from 'node:assert/strict'
import test from 'node:test'
import { blank, clip, validate, edit, stop } from '../src/model.ts'
import { calibrate, cameraFrame, cameraSpan, validAngle, validSpan } from '../src/camera-time.ts'
import { cameraGrid, cameraRun, switchBounds } from '../src/multicam.ts'
import { pictureTime } from '../src/retime.ts'
import { matchSource, sourceUses } from '../src/match.ts'
import { interchange } from '../src/interchange.ts'
import { parseCommands } from '../src/quick.ts'
import { operation, plan } from '../src/commands.ts'

function setup() {
  const p = blank()
  p.assets = ['a', 'b'].map((id) => ({
    id,
    name: id,
    kind: 'video',
    frames: 54000,
    width: 1920,
    height: 1080,
    hasSound: true,
  }))
  const c = { ...clip(p.assets[0], 80), offset: 600, len: 52200 }
  p.clips = [c]
  const alt = calibrate({ id: 'b', delta: 0 }, 600, 52799, 5, -14)
  const angles = [{ id: 'a', delta: 0 }, alt]
  const op = {
    type: 'multicam',
    id: c.id,
    angles,
    cuts: [
      { frame: 80, camera: 1 },
      { frame: 230, camera: 2 },
    ],
  }
  return { p, c, alt, angles, op }
}
test('two-point calibration is monotone at render rates and inverse bounds work for both drift directions', () => {
  for (const change of [-14, -1, 1, 13]) {
    const angle = calibrate({ id: 'x', delta: 0 }, 10, 117, -5, -5 + change)
    let previous = -Infinity
    for (let t = -4; t <= 230; t += 0.125) {
      const actual = cameraFrame(angle, t)
      assert.ok(actual >= previous)
      previous = actual
    }
    for (const len of [1, 24, 55, 87, 200]) {
      const { a, b } = cameraSpan(angle, 0, 200, len)
      for (let i = 0; i < 200; i++) assert.equal(i >= a && i < b, validSpan(angle, i, 1, len))
    }
  }
})
test('a 29 minute camera correction survives a roll, a split, trimming, save and reverse frame lookup', () => {
  const { p, c, alt, angles, op } = setup()
  const q = plan(p, [operation.parse(op)]).project
  assert.equal(cameraFrame(alt, 600), 605)
  assert.equal(cameraFrame(alt, 52799), 52785)
  const roll = edit(q, { type: 'cameraRoll', id: c.id, frame: 230, delta: 30 })
  const part = roll.clips[1]
  const split = edit(roll, { type: 'split', id: part.id, frame: 26000 })
  const trim = edit(split, {
    type: 'change',
    id: part.id,
    patch: { start: part.start + 10, offset: part.offset + 10, len: split.clips[1].len - 10 },
  })
  const restored = validate(JSON.parse(JSON.stringify(trim)))
  const view = cameraGrid(p, c, stop(c), angles)
  assert.equal(view.clips[1].muted, true)
  for (const t of [279, 640, 25999, 26000, 44200, stop(c) - 1]) {
    const expected = t + 520 + 5 + Math.round((-19 * (t - 80)) / 52199)
    const { match } = matchSource(restored, t)
    assert.equal(match.asset, 'b')
    assert.equal(match.sourceFrame, expected)
    assert.ok(sourceUses(restored, 'b', expected).some((x) => x.a <= t && x.b > t))
    assert.equal(pictureTime(view.clips[1], t + 520), expected)
  }
  assert.equal(cameraRun(restored, restored.clips.at(-1)).angles[1].drift.change, -19)
  for (const format of ['edl', 'otio']) assert.throws(() => interchange(restored, format), /두 지점/)
})
test('calibration limits protect both ends of a roll and invalid metadata never reaches the renderer', () => {
  const { p, c, angles, op } = setup()
  const b = calibrate(angles[1], 600, 52799, -800, 3200)
  const active = [angles[0], b]
  const bounds = switchBounds(
    [
      { frame: 80, camera: 1 },
      { frame: 900, camera: 2 },
    ],
    1,
    c,
    stop(c),
    active,
    new Map(p.assets.map((a) => [a.id, a])),
  )
  assert.ok(cameraFrame(b, bounds.min + 520) >= 0 && cameraFrame(b, bounds.min + 519) < 0)
  const m = edit(p, op)
  const mismatch = structuredClone(m)
  mismatch.clips[1].visual = { ...mismatch.clips[1].visual, drift: undefined }
  assert.throws(() => validate(mismatch))
  assert.throws(() => edit(p, { ...op, angles: active }), /원본/)
  assert.throws(() => edit(p, { ...op, angles: [{ ...angles[0], drift: b.drift }, b] }))
  for (const drift of [
    null,
    { a: 2, b: 2, change: 1 },
    { a: 3, b: 6, change: 0.3 },
    { a: 0, b: 100, change: -100 },
    { a: -1, b: 100, change: 1 },
  ]) {
    assert.equal(validAngle({ ...b, drift }, 54000), false)
  }
  const q = parseCommands(m, c.id, 90, '멀티캠 2번 싱크 +5에서 -8').project
  assert.deepEqual(q.clips[1].visual.drift, { a: 600, b: 52799, change: -13 })
  const constant = parseCommands(q, c.id, 90, '멀티캠 2번 싱크 +2').project
  assert.deepEqual(constant.clips[1].visual, { id: 'b', delta: 2 })
})
