import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { mkdirSync, writeFileSync } from 'node:fs'
const folder = '.loop/evidence/' + (process.env.RUN || '009')
mkdirSync(folder, { recursive: true })
const srv = await preview({ preview: { host: '127.0.0.1', port: 5195, strictPort: true } })
const b = await chromium.launch({ channel: 'chrome' })
try {
  const runs = []
  for (let n = 0; n < 5; n++) {
    const page = await b.newPage({ viewport: { width: 1440, height: 900 } })
    const errs = []
    page.on('pageerror', (e) => errs.push(e.message))
    await page.addInitScript(() => {
      const observer = new MutationObserver(() => {
        if (!window.firstUI && document.querySelector('.tools')) window.firstUI = performance.now()
        if (!window.firstFrame && document.querySelector('canvas[data-frame]')) {
          window.firstFrame = performance.now()
          observer.disconnect()
        }
      })
      observer.observe(document, { attributes: true, subtree: true, childList: true })
    })
    await page.goto('http://127.0.0.1:5195')
    await page.waitForFunction(() => !!window.firstFrame)
    const data = await page.evaluate(() => ({
      firstUI: window.firstUI,
      firstFrame: window.firstFrame,
      js: performance
        .getEntriesByType('resource')
        .filter((r) => r.name.endsWith('.js'))
        .map((r) => r.encodedBodySize),
    }))
    runs.push({ ...data, errs })
    await page.close()
  }
  writeFileSync(folder + '/startup.json', JSON.stringify(runs, null, 2))
  console.log(runs)
  for (const r of runs) {
    assert.deepEqual(r.errs, [])
    assert.ok(r.firstUI > 0 && r.firstFrame >= r.firstUI)
    assert.ok(r.js.length && r.js.every((n) => n > 0))
  }
} finally {
  await b.close()
  await srv.close()
}
