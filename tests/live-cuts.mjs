import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { dualTimeline } from './dual.mjs'
const folder = '.loop/evidence/' + (process.env.RUN || '043')
mkdirSync(folder, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
try {
  await dualTimeline(page)
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Performance.enable')
  const metrics = async () =>
    Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]))
  await btn('재생').click()
  await page.waitForFunction(() => window.__fcStats().drawn >= 6)
  const before = await metrics()
  const report = await page.evaluate(async () => {
    const frame = () => Number(document.querySelector('.stage canvas').dataset.frame)
    const samples = []
    const count = () => document.querySelectorAll('.V1 .clip,.V2 .clip,.T1 .clip').length
    const base = count()
    const tick = () => new Promise((r) => requestAnimationFrame(r))
    let steps = 0,
      reason = '',
      last = frame()
    const key = async (code, ctrlKey, shiftKey, expected) => {
      const now = performance.now()
      document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, code, ctrlKey, shiftKey }))
      await tick()
      while (count() !== expected && performance.now() - now < 300) await tick()
      const current = frame()
      if (!document.querySelector('[aria-label="일시 정지"]')) reason = 'stopped'
      else if (count() !== expected) reason = 'clip count ' + count() + ' expected ' + expected
      else if (current < last) reason = 'head jumped back'
      if (reason) return false
      steps++
      samples.push(performance.now() - now)
      last = current
      return true
    }
    for (let n = 0; n < 50; n++) {
      const deadline = performance.now() + 3000
      while (frame() % 150 < 2 || frame() % 150 > 147) {
        if (performance.now() > deadline) throw Error('Playback did not reach next edit point')
        await tick()
      }
      if (!(await key('KeyS', false, true, base + 3))) break
      await new Promise((r) => setTimeout(r, 36))
      if (!(await key('KeyZ', true, false, base))) break
      await new Promise((r) => setTimeout(r, 36))
    }
    const { drawn, missed, maxGap, underruns } = window.__fcStats()
    return {
      steps,
      reason,
      frame: frame(),
      drawn,
      missed,
      maxGap,
      underruns,
      p95: samples.toSorted((a, b) => a - b)[94],
      samples,
    }
  })
  const after = await metrics()
  for (const key of ['TaskDuration', 'ScriptDuration', 'LayoutDuration', 'RecalcStyleDuration']) {
    const value = 1000 * (after[key] - before[key])
    assert.ok(Number.isFinite(value) && value >= 0)
    report[key] = value
  }
  await cdp.detach()
  writeFileSync(folder + '/live-cuts.json', JSON.stringify(report, null, 2))
  console.log({ ...report, samples: undefined })
  assert.equal(report.reason, '')
  assert.equal(report.steps, 100)
  assert.ok(report.p95 <= 80 && report.drawn > 100 && report.maxGap < 100 && !report.underruns)
  await page.keyboard.press('Control+Shift+z')
  await page.keyboard.press('m')
  await page.waitForSelector('.marker')
  await page.keyboard.press('Control+z')
  await page.waitForSelector('.marker', { state: 'detached' })
  assert.equal(await btn('일시 정지').count(), 1)
  await btn('일시 정지').click()
  await page.waitForSelector('.saved[title="저장됨"]')
  await page.reload()
  await page.waitForSelector('canvas[data-frame]')
  assert.equal(await page.locator('.V1 .clip').count(), 13)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
