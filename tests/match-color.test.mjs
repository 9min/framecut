import assert from 'node:assert/strict'
import test from 'node:test'
import { createCanvas } from '@napi-rs/canvas'
import { channelLevels, colorSuggestion, protectedLevels, rollOff } from '../src/match-color.ts'
import { matchFrames } from '../src/match-analysis.ts'
import { gains } from '../src/tone.ts'
import { blank, clip, edit } from '../src/model.ts'
import { viewRequest } from '../src/view-commands.ts'
import { analysisRequest } from '../src/analyze.ts'

const all = { mode: 'all', strength: 100 }
function image(colors) {
  const c = createCanvas(100, 10),
    ctx = c.getContext('2d')
  for (const [i, color] of colors.entries()) {
    ctx.fillStyle = color
    ctx.fillRect((i * 100) / colors.length, 0, 100 / colors.length, 10)
  }
  return ctx.getImageData(0, 0, 100, 10)
}
test('trim highlights, reject black bars and preserve exposure separately from white balance', () => {
  const a = channelLevels(image(['#646464']))
  const b = channelLevels(image(['#131313', ...Array(8).fill('#646464'), '#fdfdec']))
  for (const key of ['r', 'g', 'b']) assert.equal(b[key], a[key])
  assert.throws(() => channelLevels(image(['#000', '#fff'])), /중간 밝기/)
  assert.ok(!protectedLevels(a, b))
  const base = { temperature: -16, tint: 12, exposure: 0.1 }
  const next = { temperature: 20, tint: -18, exposure: 0.6 }
  const current = gains(base),
    reference = gains(next)
  assert.deepEqual(colorSuggestion(base, current, reference, all).patch, next)
  const dim = colorSuggestion(base, current, reference, { mode: 'light', strength: 50 })
  assert.deepEqual(dim.patch, { ...base, exposure: 0.35 })
  assert.deepEqual(colorSuggestion(base, current, reference, { mode: 'color', strength: 100 }).patch, {
    ...next,
    exposure: base.exposure,
  })
  assert.throws(() => colorSuggestion(base, current, reference, { mode: 'all', strength: 0 }))
  const limited = colorSuggestion({}, gains({}), gains({ temperature: -85, tint: 110, exposure: 3 }), all)
  assert.ok(limited.limited)
  assert.deepEqual(limited.patch, { temperature: -55, tint: 55, exposure: 2 })
  assert.equal(rollOff({ highlights: -95 }, limited.patch).highlights, -100)
})
test('text commands specify a reference in seconds and optional mode and intensity', () => {
  assert.deepEqual(analysisRequest('1.5초 기준 색 맞추기 60%'), {
    type: 'matchColor',
    reference: 45,
    mode: 'all',
    strength: 60,
  })
  assert.equal(analysisRequest('3초에 노출 맞추기').mode, 'light')
  assert.deepEqual(viewRequest('색 맞추기 열기'), { type: 'open_panel', name: 'matchColor' })
})
test('analyze a nested shot, render multiple proposals from one decode, release the sample on success and rejection', async (t) => {
  const native = globalThis.OffscreenCanvas
  globalThis.OffscreenCanvas = class {
    constructor(w, h) {
      return createCanvas(w, h)
    }
  }
  t.after(() => {
    if (native) globalThis.OffscreenCanvas = native
    else delete globalThis.OffscreenCanvas
  })
  const base = blank()
  base.assets = [{ id: 'a', name: 'a', frames: 120, width: 480, height: 270, kind: 'video', hasSound: false }]
  base.clips = [clip(base.assets[0], 0)]
  const p = edit(base, { type: 'nest', ids: [base.clips[0].id] })
  const snapshot = JSON.stringify(p)
  let decoded = 0,
    closed = 0,
    drawn = 0
  const sample = {
    displayWidth: 480,
    displayHeight: 270,
    draw(ctx, x, y, w, h) {
      drawn++
      ctx.fillStyle = '#606060'
      ctx.fillRect(x, y, w, h)
      ctx.fillStyle = '#f3f3f3'
      ctx.fillRect(x, y, w / 10, h)
    },
    close() {
      closed++
    },
  }
  const bank = {
    video: async () => ({
      origin: 0,
      video: {
        async *samplesAtTimestamps() {
          decoded++
          yield sample
        },
      },
    }),
  }
  const task = { ...all, type: 'colorFrames', frame: 8, id: p.clips[0].id, reference: image(['#c6c6c6']) }
  const result = await matchFrames(p, bank, task)
  assert.ok(result.protectedRange && result.patch.exposure > 0)
  assert.ok(result.patch.highlights < 0)
  assert.ok(drawn > 2)
  assert.equal(decoded, 1)
  assert.equal(closed, 1)
  assert.equal(JSON.stringify(p), snapshot)
  await assert.rejects(() => matchFrames(p, bank, { ...task, reference: result.before }), /비슷/)
  assert.equal(closed, 2)
  await assert.rejects(() => matchFrames(p, bank, { ...task, reference: 120 }), /기준 프레임/)
  await assert.rejects(() => matchFrames({ ...p, locks: { V1: true } }, bank, task), /잠기지/)
  assert.equal(decoded, 2)
})
