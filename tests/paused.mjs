import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { dualTimeline } from './dual.mjs'
const dir = '.loop/evidence/' + (process.env.RUN || 'local')
mkdirSync(dir, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(9000)
try {
  await dualTimeline(page)
  await page.evaluate(() => document.fonts.ready)
  const jump = async (f) => {
    await page.getByRole('button', { name: '재생 위치', exact: true }).click()
    const input = page.getByLabel('재생 위치', { exact: true })
    await input.fill(String(f / 30))
    await input.press('Enter')
    await page.locator('.stage canvas[data-frame="' + f + '"]').waitFor()
  }
  await jump(29)
  await page.locator('.tone summary').click()
  await page.locator('input[type=range][aria-label="색온도"]').waitFor()
  const results = await page.evaluate(async () => {
    const { VideoSampleSink } = await import('/src/codecs.ts')
    const proto = VideoSampleSink.prototype
    let reads = 0
    for (const name of ['getSample', 'samplesAtTimestamps']) {
      const original = proto[name]
      proto[name] = function (...args) {
        reads++
        return original.apply(this, args)
      }
    }
    const slider = document.querySelector('input[type=range][aria-label="색온도"]')
    const canvas = document.querySelector('.stage canvas')
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    const tick = () => new Promise((r) => requestAnimationFrame(() => r(performance.now())))
    const results = [],
      feedback = []
    let warm, cool
    for (let k = 0; k < 33; k++) {
      const before = window.__fcStats().seekMs.length
      await tick()
      const time = performance.now()
      set.call(slider, String(k % 2 ? 38 : -38))
      slider.dispatchEvent(new Event('input', { bubbles: true }))
      let now = await tick()
      while (window.__fcStats().seekMs.length <= before) {
        if (now - time > 2300) throw Error('waiting for preview ' + k)
        now = await tick()
      }
      if (canvas.dataset.frame !== '29') throw Error('미리보기 위치 불일치')
      if (k > 0) {
        feedback.push(now - time)
        results.push(window.__fcStats().seekMs.at(-1))
      }
      if (k > 30) {
        const ctx = canvas.getContext('2d')
        const rgb = [...ctx.getImageData(canvas.width * 0.4, canvas.height * 0.57, 1, 1).data]
        if (k === 31) warm = rgb
        else cool = rgb
      }
    }
    slider.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
    const sorted = results.toSorted((a, b) => a - b)
    return {
      reads,
      p50: sorted[15],
      p95: sorted[30],
      worst: sorted[31],
      input95: feedback.toSorted((a, b) => a - b)[30],
      warm,
      cool,
      results,
      feedback,
    }
  })
  assert.notDeepEqual(results.warm, results.cool)
  if (!process.env.FRAMECUT_RECHECK) assert.ok(results.reads <= 4, JSON.stringify(results))
  await jump(28)
  await jump(29)
  const returned = await page
    .locator('.stage canvas')
    .evaluate((c) => [...c.getContext('2d').getImageData(c.width * 0.4, c.height * 0.57, 1, 1).data])
  assert.deepEqual(returned, results.cool)
  assert.deepEqual(errors, [])
  writeFileSync(dir + '/paused.json', JSON.stringify(results, null, 2))
  console.log('PASS paused', { ...results, feedback: undefined, results: undefined })
} finally {
  await browser.close()
}
