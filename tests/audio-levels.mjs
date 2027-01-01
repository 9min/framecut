import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
const dir = '.loop/evidence/' + (process.env.RUN || 'local')
mkdirSync(dir, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage()
  await page.goto('http://127.0.0.1:5180')
  const result = await page.evaluate(async () => {
    const { fadeLevel } = await import('/src/fades.ts')
    const { fillLevels } = await import('/src/audio-levels.ts')
    const { SPF } = await import('/src/primitives.ts')
    const block = 6 * SPF,
      frames = 360
    const cases = ['power', 'smooth', 'linear', 'quadratic'].map((curve, index) => ({
      fadeIn: { a: 0, b: 60, curve },
      fadeOut: { a: frames - 90, b: frames, curve },
      volume: Array.from({ length: frames }, (_, i) => ({
        frame: i,
        db: Math.sin((i + index) / 8) * 12 - 12,
      })),
    }))
    const direct = new Float64Array(block)
    const output = new Float64Array(block)
    const parent = Float64Array.from({ length: block }, (_, i) => 0.8 + 0.2 * Math.sin(i / 200.0))
    function scalar(c, f) {
      for (let i = 0; i < block; i++) direct[i] = fadeLevel(c, f + i / SPF) * parent[i]
    }
    function batched(c, f) {
      fillLevels(output, c, f, block, parent)
    }
    function run(fn, dest) {
      let sum = 0
      const t = performance.now()
      for (const c of cases)
        for (let f = 0; f < frames; f += 6) {
          fn(c, f)
          sum += dest[(f * 499) % block]
        }
      return { ms: performance.now() - t, sum }
    }
    let worst = 0
    for (const c of cases)
      for (let f = 0; f < frames; f += 6) {
        scalar(c, f)
        batched(c, f)
        for (let i = 0; i < block; i++) worst = Math.max(worst, Math.abs(direct[i] - output[i]))
      }
    const before = [],
      after = []
    for (let i = 0; i < 6; i++) {
      if (i % 2) {
        after.push(run(batched, output))
        before.push(run(scalar, direct))
      } else {
        before.push(run(scalar, direct))
        after.push(run(batched, output))
      }
    }
    const median = (rows) => {
      const times = rows.map((r) => r.ms).sort((a, b) => a - b)
      return (times[2] + times[3]) / 2
    }
    return {
      samples: cases.length * frames * SPF,
      worst,
      before,
      after,
      scalar: median(before),
      block: median(after),
    }
  })
  assert.ok(result.worst < 1e-11, JSON.stringify(result))
  for (let i = 0; i < 6; i++) assert.ok(Math.abs(result.before[i].sum - result.after[i].sum) < 1e-9)
  writeFileSync(dir + '/audio-levels.json', JSON.stringify(result, null, 2))
  console.log('PASS audio-levels', {
    samples: result.samples,
    worst: result.worst,
    scalar: result.scalar,
    block: result.block,
  })
} finally {
  await browser.close()
}
