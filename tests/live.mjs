import { dualTimeline } from './dual.mjs'
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const folder = '.loop/evidence/' + (process.env.RUN || '041')
mkdirSync(folder, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.setDefaultTimeout(8000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
try {
  await dualTimeline(page)
  await page.evaluate(async () => {
    await document.fonts.ready
    window.pressSamples = []
    window.selectionCommits = []
    window.slowPaints = []
    if (PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')) {
      new PerformanceObserver((entries) => {
        for (const e of entries.getEntries()) {
          if (window.slowPaints.length === 40) return
          const scriptMs = e.scripts.reduce((sum, x) => sum + x.duration, 0)
          window.slowPaints.push({
            ms: e.duration,
            scriptMs,
            ui: e.firstUIEventTimestamp > 0,
            styleMs: e.styleAndLayoutStart ? e.startTime + e.duration - e.styleAndLayoutStart : 0,
          })
        }
      }).observe({ type: 'long-animation-frame' })
    }
    window.addEventListener(
      'pointerdown',
      (e) => {
        const node = e.target.closest('.clip')
        if (!node) return
        const t = performance.now()
        const observer = new MutationObserver(() => {
          if (node.classList.contains('selected')) {
            window.selectionCommits.push(performance.now() - t)
            observer.disconnect()
          }
        })
        observer.observe(node, { attributes: true, attributeFilter: ['class'] })
        const check = () => {
          if (node.classList.contains('selected')) window.pressSamples.push(performance.now() - t)
          else if (performance.now() - t < 1000) requestAnimationFrame(check)
        }
        requestAnimationFrame(check)
      },
      true,
    )
  })
  const pause = page.getByRole('button', { name: '일시 정지', exact: true })
  await page.getByRole('button', { name: '재생', exact: true }).click()
  await page.waitForFunction(() => window.__fcStats().drawn > 4)
  const pos = await page.locator('.V1 .clip').evaluateAll((nodes) =>
    nodes.slice(0, 6).map((n) => {
      const b = n.getBoundingClientRect()
      return [b.left + b.width / 2, b.top + b.height / 2]
    }),
  )
  for (let i = 0; i < 100; i++) {
    const index = (i + 1) % 6
    await page.mouse.click(...pos[index])
    await page.waitForTimeout(65)
    if (!(await pause.count())) break
  }
  const report = await page.evaluate(() => {
    const { drawn, missed, underruns, maxGap, starved, frames } = window.__fcStats()
    const gaps = frames.toSorted((a, b) => a - b)
    const interval = (q) => gaps[Math.ceil(gaps.length * q) - 1]
    return {
      count: window.pressSamples.length,
      frameP95: interval(0.95),
      frameP99: interval(0.99),
      over50: gaps.filter((gap) => gap > 50).length,
      starved,
      commitP95: window.selectionCommits.toSorted((a, b) => a - b)[94],
      slowPaints: window.slowPaints,
      drawn,
      missed,
      underruns,
      maxGap,
      p95: window.pressSamples.toSorted((a, b) => a - b)[Math.ceil(window.pressSamples.length * 0.95) - 1],
      samples: window.pressSamples,
      frame: Number(document.querySelector('canvas').dataset.frame),
    }
  })
  report.running = !!(await pause.count())
  writeFileSync(folder + '/live.json', JSON.stringify(report, null, 2))
  console.log('live selection', { ...report, samples: undefined, slowPaints: report.slowPaints.length })
  assert.equal(report.running, true, 'selecting clips interrupted playback')
  assert.equal(report.count, 100)
  assert.ok(report.drawn > 160 && report.p95 < 80 && report.frame > 160 && report.frame < 600)
  assert.deepEqual(errors, [])
  await pause.click()
} finally {
  await browser.close()
}
