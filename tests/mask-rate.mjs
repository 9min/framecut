import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
const folder = '.loop/evidence/' + (process.env.RUN || 'mask-rate')
mkdirSync(folder, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage()
  await page.goto(process.env.FRAMECUT_RECHECK === '1' ? 'http://127.0.0.1:5194' : 'http://127.0.0.1:5180')
  await page.waitForSelector('.stage canvas[data-frame]')
  const result = await page.evaluate(async () => {
    const { SoftMask } = await import('/src/soft-mask.ts')
    const { vignette, sky } = await import('/src/gradient.ts')
    const width = 1920,
      height = 1080
    const dest = new OffscreenCanvas(width, height)
    const ctx = dest.getContext('2d')
    let rotate = false,
      shift = false
    const polygon = [
      { x: 15, y: 22 },
      { x: 77, y: 18 },
      { x: 88, y: 72 },
      { x: 19, y: 85 },
    ]
    const grades = [
      { polygon, feather: 24, gradient: sky },
      { polygon, feather: 36, invertMask: true, gradient: vignette },
    ]
    const mask = new SoftMask()
    const proto = Object.getPrototypeOf(ctx)
    let gradients = 0
    for (const name of ['createLinearGradient', 'createRadialGradient']) {
      const original = proto[name]
      proto[name] = function (...args) {
        gradients++
        return original.apply(this, args)
      }
    }
    function draw(n, g) {
      ctx.save()
      ctx.clearRect(0, 0, width, height)
      ctx.translate(width / 2 + ((n % 10) - 5) * 2, height / 2)
      if (rotate) {
        ctx.rotate(0.237)
        ctx.scale(0.77, 0.77)
      }
      if (shift) {
        ctx.translate(0.35, 0.4)
        ctx.scale(0.88, 0.88)
      }
      const out = mask.begin(ctx)
      out.fillStyle = n % 3 === 0 ? '#55AACC' : '#abc'
      out.fillRect(-width / 2, -height / 2, width, height)
      mask.finish(ctx, g, width, height)
      ctx.restore()
    }
    function block(n) {
      for (let i = 0; i < 8; i++) draw(n + i, grades[i % 2])
      const alpha = ctx.getImageData(45, 100, 1, 1).data[3]
      if (alpha < 200) throw Error('blank mask ' + alpha)
    }
    for (let i = 0; i < 3; i++) block(i * 8)
    const warm = gradients,
      times = []
    for (let i = 0; i < 24; i++) {
      const start = performance.now()
      block(i * 8)
      times.push(performance.now() - start)
    }
    const calls = gradients - warm
    const sorted = times.toSorted((a, b) => a - b)
    // The animated path always evaluates the alpha directly. Compare each
    // channel's coverage independently of the input image colors.
    const checks = []
    for (const move of ['none', 'rotate', 'shift']) {
      rotate = move === 'rotate'
      shift = move === 'shift'
      for (const g of [
        ...grades,
        { ...grades[0], invertMask: true },
        { ...grades[1], invertMask: false },
        { ...grades[0], gradient: { ...sky, hold: 35, reverse: true } },
        { ...grades[0], crop: { left: 15, right: 0, top: 12, bottom: 5 } },
        { ...grades[0], matte: 'ellipse', polygon: undefined },
        { ...grades[0], gradient: { ...sky, y2: 14, hold: 95 } },
        { ...grades[1], gradient: { ...vignette, hold: 94 } },
      ]) {
        const read = (grade) => {
          draw(5, grade)
          return ctx.getImageData(0, 0, width, height).data
        }
        const a = read(g)
        const { x1, y1, x2, y2, hold } = g.gradient
        const b = read({ ...g, gradient: { ...g.gradient, keys: [{ frame: 0, x1, y1, x2, y2, hold }] } })
        let max = 0,
          inside = 0,
          changed = 0,
          sum = 0
        for (let i = 3; i < a.length; i += 4) {
          const e = Math.abs(a[i] - b[i]),
            x = (i >>> 2) % width,
            y = Math.floor((i >>> 2) / width)
          if (!e) continue
          max = Math.max(max, e)
          if (x >= 2 && x < width - 2 && y >= 2 && y < height - 2) inside = Math.max(inside, e)
          sum += e
          changed++
        }
        checks.push({ max, inside, changed, mean: sum / (width * height) })
      }
    }
    return {
      p50: sorted[11],
      p95: sorted[22],
      elapsed: times.reduce((n, v) => n + v, 0),
      frames: 192,
      calls,
      warm,
      times,
      checks,
    }
  })
  writeFileSync(folder + '/mask-rate.json', JSON.stringify(result, null, 2))
  console.log(
    'mask-rate',
    result.p50,
    result.p95,
    result.elapsed,
    result.calls,
    result.warm,
    result.checks.map((c) => c.max),
  )
  if (process.env.FRAMECUT_RECHECK !== '1') assert.equal(result.calls, 0)
  for (const c of result.checks) assert.ok(c.max <= 3 && c.mean < 0.4, JSON.stringify(c))
} finally {
  await browser.close()
}
