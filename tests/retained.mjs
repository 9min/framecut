import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { prepareSequence } from './bench-page.mjs'
import { measureSeek } from './seek-driver.mjs'

const folder = '.loop/evidence/' + (process.env.RUN || 'local')
mkdirSync(folder, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.setDefaultTimeout(10000)
  page.on('pageerror', (e) => errors.push(e.message))
  const cdp = await page.context().newCDPSession(page)
  await page.goto(process.env.FRAMECUT_RECHECK === '1' ? 'http://127.0.0.1:5194' : 'http://127.0.0.1:5180')
  await page.locator('canvas[data-frame]').waitFor()
  await prepareSequence(page)
  await page.evaluate(() => document.fonts.ready)
  const readings = []
  // Always finish with the same frame and selection. Do not use this page
  // to estimate latency. CDP and garbage collection can stall rendering.
  const home = async () => {
    await page.keyboard.press('Home')
    await page.locator('.stage canvas[data-frame="0"]').waitFor()
  }
  await home()
  for (let i = 0; i < 8; i++) {
    await measureSeek(page, 1800, 12)
    await home()
    await page.keyboard.press('l')
    await page.waitForFunction(() => window.__fcStats().drawn >= 12)
    await page.keyboard.press('k')
    await home()
    await page.waitForTimeout(180)
    const before = await cdp.send('Runtime.getHeapUsage')
    await cdp.send('HeapProfiler.collectGarbage')
    const { usedSize, embedderHeapUsedSize, backingStorageSize } = await cdp.send('Runtime.getHeapUsage')
    const { nodes, documents, jsEventListeners } = await cdp.send('Memory.getDOMCounters')
    readings.push({
      cycle: i + 1,
      before: before.usedSize,
      usedSize,
      embedderHeapUsedSize,
      backingStorageSize,
      nodes,
      documents,
      jsEventListeners,
    })
  }
  assert.deepEqual(errors, [])
  const median = (group, key) => group.map((x) => x[key]).sort((a, b) => a - b)[1]
  const early = median(readings.slice(2, 5), 'usedSize')
  const late = median(readings.slice(5), 'usedSize')
  const result = {
    early,
    late,
    growth: 100 * (late / early - 1),
    nodes: median(readings.slice(5), 'nodes'),
    listeners: median(readings.slice(5), 'jsEventListeners'),
    warmup: 2,
    chrome: browser.version(),
    readings,
  }
  writeFileSync(folder + '/retained.json', JSON.stringify(result, null, 2))
  console.log({ early, late, growth: result.growth, nodes: result.nodes })
} finally {
  await browser.close()
}
