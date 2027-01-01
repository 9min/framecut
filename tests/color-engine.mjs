import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
const dir = '.loop/evidence/' + (process.env.RUN || '030')
mkdirSync(dir, { recursive: true })
const results = []
for (const gpu of [true, false]) {
  const b = await chromium.launch({ channel: 'chrome', args: gpu ? [] : ['--disable-webgl'] })
  try {
    const page = await b.newPage()
    page.on('console', (e) => {
      if (e.type() === 'warning') console.log(e.text().slice(0, 180))
    })
    if (!gpu)
      await page.addInitScript(() => {
        const native = OffscreenCanvas.prototype.getContext
        OffscreenCanvas.prototype.getContext = function (name, ...args) {
          return name === 'webgl2' ? null : native.call(this, name, ...args)
        }
      })
    await page.goto('http://127.0.0.1:5180')
    await page.waitForSelector('canvas[data-frame]')
    const result = await page.evaluate(async () => {
      const { ColorPipeline } = await import('/src/color-pipeline.ts')
      const { parseCube } = await import('/src/grade.ts')
      const p = new ColorPipeline()
      const s = {
        draw(ctx) {
          ctx.fillStyle = '#2f71af'
          ctx.fillRect(0, 0, 32, 16)
          ctx.fillStyle = '#00ff00'
          ctx.fillRect(0, 16, 32, 16)
        },
      }
      const lut = parseCube(
        'invert.cube',
        'LUT_3D_SIZE 2\n1 1 1\n0 1 1\n1 0 1\n0 0 1\n1 1 0\n0 1 0\n1 0 0\n0 0 0',
      )
      const c = p.filter(s, 32, 32, { chroma: { color: '#00ff00', tolerance: 12, softness: 10 } }, lut)
      const target = new OffscreenCanvas(32, 32).getContext('2d', { willReadFrequently: true })
      target.drawImage(c, 0, 0)
      const at = (y) => [...target.getImageData(5, y, 1, 1).data]
      const summary = { gpu: p.accelerated, top: at(3), bottom: at(20) }
      // Include neutral, low and high patches, colored pixels, keyed green and
      // a partial LUT. Reuse a single pipeline to catch stale shader uniforms.
      const samples = ['#000000', '#1c1c1c', '#707070', '#bebebe', '#ffffff', '#cb9081', '#00ff00', '#ed1706']
      const strip = {
        draw(ctx) {
          for (const [i, value] of samples.entries()) {
            ctx.fillStyle = value
            ctx.fillRect(i, 0, 1, 1)
          }
        },
      }
      const tone = { temperature: 43, tint: -30, exposure: -0.45, shadows: 57, highlights: -80 }
      const read = (tone, lut, amount = 100) => {
        target.clearRect(0, 0, 32, 32)
        target.drawImage(
          p.filter(
            strip,
            8,
            1,
            { amount, chroma: { color: '#00ff00', tolerance: 12, softness: 10 } },
            lut,
            tone,
          ),
          0,
          0,
        )
        return [...target.getImageData(0, 0, 8, 1).data]
      }
      summary.tones = [read(tone), read(tone, lut, 38), read({ exposure: 1 }), read(undefined)]
      summary.gpu = p.accelerated
      p.dispose()
      return summary
    })
    console.log('WebGL', result.gpu, 'key', result.top, result.bottom, 'tones', result.tones[0].slice(8, 12))
    for (const colors of result.tones) assert.deepEqual(colors.slice(24, 28), [0, 0, 0, 0])
    assert.deepEqual(result.tones[3].slice(8, 12), [112, 112, 112, 255])
    assert.ok(Math.abs(result.tones[2][8] - 154) <= 1)
    assert.ok(result.tones[0][8] > result.tones[0][10] + 12)
    if (!gpu) assert.equal(result.gpu, false)
    assert.deepEqual(result.bottom, [0, 0, 0, 0])
    for (let i = 0; i < 4; i++) assert.ok(Math.abs(result.top[i] - [208, 142, 80, 255][i]) <= 2)
    results.push(result)
  } finally {
    await b.close()
  }
}
for (let i = 0; i < results[0].tones.length; i++) {
  const gpu = results[0].tones[i],
    cpu = results[1].tones[i]
  const difference = Math.max(...gpu.map((x, j) => Math.abs(x - cpu[j])))
  assert.ok(difference <= 2, JSON.stringify({ gpu, cpu, difference }))
}
writeFileSync(dir + '/color-engine.json', JSON.stringify(results, null, 2))
