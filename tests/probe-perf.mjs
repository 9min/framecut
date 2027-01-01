import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const folder = '.loop/evidence/' + (process.env.RUN || 'local')
mkdirSync(folder, { recursive: true })
const b = await chromium.launch({ channel: 'chrome' })
try {
  const page = await b.newPage({ viewport: { width: 1440, height: 900 } })
  await page.goto('http://127.0.0.1:5180/')
  await page.waitForSelector('canvas[data-frame]')
  await page.evaluate(async () => {
    const input = document.createElement('input')
    input.id = 'perf-images'
    input.type = 'file'
    input.hidden = true
    input.multiple = true
    document.body.appendChild(input)
    const { probe } = await import('/src/probe.ts')
    const { inspect } = await import('/src/media.ts')
    const Native = window.Worker
    window.messages = 0
    window.Worker = class extends Native {
      constructor(url, opts) {
        super(url, opts)
        if (String(url).includes('probe.worker'))
          this.addEventListener('message', (e) => {
            if (e.data.asset) window.messages++
          })
      }
    }
    window.test = async (worker) => {
      const files = Array.from(input.files)
      window.messages = 0
      const start = performance.now()
      let last = start,
        gap = 0
      const raf = () => {
        const now = performance.now()
        gap = Math.max(gap, now - last)
        last = now
        id = requestAnimationFrame(raf)
      }
      let id = requestAnimationFrame(raf)
      const assets = []
      if (worker) assets.push(...(await probe(files, () => {}, new AbortController().signal)))
      else for (const f of files) assets.push(await inspect(f))
      const elapsed = performance.now() - start
      cancelAnimationFrame(id)
      gap = Math.max(gap, performance.now() - last)
      return {
        worker,
        elapsed,
        gap,
        workersDone: window.messages,
        assets: assets.map((a) => [
          a.name,
          a.kind,
          a.frames,
          a.width,
          a.height,
          a.hasSound,
          !!a.poster,
          !!a.strip,
        ]),
      }
    }
  })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Performance.enable')
  const busy = async () =>
    (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value * 1000
  const results = []
  for (const count of [3, 12]) {
    await page
      .locator('#perf-images')
      .setInputFiles(Array.from({ length: count }, (_, i) => '.loop/media/' + (i % 2 ? 'B' : 'A') + '.mp4'))
    let base
    for (let i = 0; i < 6; i++) {
      for (const mode of i % 2 ? [true, false] : [false, true]) {
        const t = await busy()
        const result = await page.evaluate((worker) => window.test(worker), mode)
        result.busy = (await busy()) - t
        assert.equal(result.workersDone, mode ? count : 0)
        if (!base) base = result.assets
        assert.deepEqual(result.assets, base)
        delete result.assets
        results.push({ ...result, count, i })
        console.log(
          count,
          i,
          mode ? 'worker' : 'main',
          ...[result.elapsed, result.busy, result.gap].map((x) => x.toFixed(1)),
        )
        writeFileSync(folder + '/probe-perf.json', JSON.stringify(results, null, 2))
      }
    }
    for (const mode of [false, true]) {
      const med = (k) => {
        const v = results
          .filter((r) => r.worker === mode && r.count === count)
          .map((r) => r[k])
          .sort((a, b) => a - b)
        return (v[2] + v[3]) / 2
      }
      console.log(count, mode ? 'worker' : 'main', 'median ms', ['elapsed', 'busy', 'gap'].map(med))
    }
  }
} finally {
  await b.close()
}
