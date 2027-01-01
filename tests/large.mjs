import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const folder = '.loop/evidence/' + (process.env.RUN || '008')
mkdirSync(folder, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.on('pageerror', (e) => console.log(e.message))
  await page.goto(process.env.FRAMECUT_RECHECK === '1' ? 'http://127.0.0.1:5194' : 'http://127.0.0.1:5180')
  await page.waitForSelector('canvas[data-frame]')
  await page.evaluate(async () => {
    const { initial, save } = await import('/src/store.ts')
    const { clip } = await import('/src/model.ts')
    const s = initial()
    s.project.clips = Array.from({ length: 1000 }, (_, i) => ({
      ...clip(s.project.assets[i % 6], i * 108),
      len: 108,
    }))
    s.revision = 1
    s.selection = s.project.clips[0].id
    await save(s, {})
  })
  const t = Date.now()
  await page.reload()
  await page.waitForSelector('canvas[data-frame]')
  const loadMs = Date.now() - t
  const visible = await page.locator('.V1 .clip').count()
  const measure = await page.evaluate(async () => {
    const slider = document.querySelector('[aria-label="타임라인 확대"]')
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    const tick = () => new Promise((r) => requestAnimationFrame(r))
    const gaps = []
    for (let k = 0; k < 20; k++) {
      const t = performance.now()
      set.call(slider, String(Math.log(0.55 + 4.45 * (0.3 + k * 0.03))))
      slider.dispatchEvent(new Event('input', { bubbles: true }))
      await tick()
      gaps.push(performance.now() - t)
    }
    set.call(slider, Math.log(5))
    slider.dispatchEvent(new Event('input', { bubbles: true }))
    await tick()
    await tick()
    const fiveTimesClips = document.querySelectorAll('.V1 .clip').length
    set.call(slider, slider.max)
    slider.dispatchEvent(new Event('input', { bubbles: true }))
    await tick()
    const scroller = document.querySelector('.timeline-scroll')
    scroller.scrollLeft = scroller.scrollWidth * 0.5
    await tick()
    await tick()
    await tick()
    return {
      gaps,
      fiveTimesClips,
      width: scroller.scrollWidth,
      clips: document.querySelectorAll('.V1 .clip').length,
      nodes: document.querySelectorAll('*').length,
    }
  })
  const report = { loadMs, visible, p95: measure.gaps.toSorted((a, b) => a - b)[18], ...measure }
  writeFileSync(folder + '/large.json', JSON.stringify(report, null, 2))
  console.log(report)
  assert.ok(measure.clips > 0 && measure.clips < 25, 'too many DOM nodes outside viewport')
  // Check input handlers after crossing both the virtualization and compact thresholds.
  await page.keyboard.press('Shift+z')
  await page.waitForFunction(() => document.querySelectorAll('.V1 .clip.compact').length === 1000)
  const second = page.locator('.V1 .compact[data-start="108"]')
  await second.press('Enter')
  await page.waitForSelector('canvas[data-frame="108"]')
  assert.equal(await second.getAttribute('aria-pressed'), 'true')
  await page.keyboard.press('Equal')
  const slider = page.getByRole('slider', { name: '타임라인 확대' })
  assert.ok(Math.abs(Math.exp(Number(await slider.inputValue())) - 1.3) < 0.001)
  await page
    .locator('.V1 .compact[data-start="864"]')
    .dispatchEvent('pointerdown', { button: 0, shiftKey: true })
  await page.waitForFunction(() => document.querySelectorAll('.V1 .compact.selected').length === 2)
  assert.deepEqual(
    await page
      .locator('.V1 .compact.selected')
      .evaluateAll((nodes) => nodes.map((x) => Number(x.dataset.start))),
    [108, 864],
  )
  await page.keyboard.press('Minus')
  assert.ok(Math.abs(Number(await slider.inputValue())) < 0.001)
} finally {
  await browser.close()
}
