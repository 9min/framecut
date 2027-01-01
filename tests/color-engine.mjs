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
      p.dispose()
      return summary
    })
    console.log(result)
    if (!gpu) assert.equal(result.gpu, false)
    assert.deepEqual(result.bottom, [0, 0, 0, 0])
    for (let i = 0; i < 4; i++) assert.ok(Math.abs(result.top[i] - [208, 142, 80, 255][i]) <= 2)
    results.push(result)
  } finally {
    await b.close()
  }
}
writeFileSync(dir + '/color-engine.json', JSON.stringify(results, null, 2))
