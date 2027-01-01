import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const folder = '.loop/evidence/' + (process.env.RUN || 'marker-load')
mkdirSync(folder, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const compare = process.env.FRAMECUT_RECHECK === '1'
const count = compare ? 12000 : 135000,
  step = compare ? 9 : 4
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(compare ? 20000 : 8500)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const stage = (f) => page.locator('.stage canvas[data-frame="' + f + '"]').waitFor()
  await page.goto(compare ? 'http://127.0.0.1:5194' : 'http://127.0.0.1:5180')
  await page.waitForSelector('.stage canvas[data-frame]')
  await page.evaluate(
    async ({ count, step }) => {
      const { initial, save } = await import('/src/store.ts')
      const { clip, validate } = await import('/src/model.ts')
      const s = initial(),
        p = s.project
      p.clips = [{ ...clip(undefined, 0), len: 64, id: 'start' }, clip(undefined, count * step - 90)]
      p.markers = Array.from({ length: count }, (_, i) => i * step)
      s.selection = 'start'
      s.revision = 1
      s.head = 0
      validate(p)
      await save(s, {})
    },
    { count, step },
  )
  const t = Date.now()
  await page.reload()
  await stage(0)
  const loadMs = Date.now() - t
  const all = page.locator('.marker')
  const groups = await all.count()
  const checks = {}
  if (!compare) {
    const group = all.nth(5)
    const first = Number(await group.getAttribute('data-frame'))
    const represented = await all.evaluateAll((ns) => ns.reduce((sum, n) => sum + Number(n.dataset.count), 0))
    assert.equal(represented, count)
    Object.assign(checks, { first, represented })
    assert.ok(groups < 130)
    assert.ok(Number(await group.getAttribute('data-count')) > 1)
    await page.screenshot({ path: folder + '/dense-markers.png' })
    await group.click()
    await stage(first)
    await page.keyboard.press('Shift+ArrowDown')
    await stage(first + step)
    await page.keyboard.press('Shift+ArrowUp')
    await stage(first)
    await page.keyboard.press('Home')
    await stage(0)
  }
  const times = await page.evaluate(async () => {
    const slider = document.querySelector('[aria-label="타임라인 확대"]')
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    const tick = () => new Promise((r) => requestAnimationFrame(() => r(performance.now())))
    const gaps = []
    for (let i = 0; i < 25; i++) {
      const now = await tick()
      set.call(slider, String((+slider.max * i) / 24))
      slider.dispatchEvent(new Event('input', { bubbles: true }))
      const gap = (await tick()) - now
      if (i) gaps.push(gap)
    }
    const sorted = [...gaps].sort((a, b) => a - b)
    return { p50: sorted[11], p95: sorted[22], gaps }
  })
  const result = { count, groups, loadMs, p50: times.p50, p95: times.p95, gaps: times.gaps }
  if (!compare) {
    await page.locator('.marker[data-frame="16"][data-count="1"]').waitFor()
    const start = page.locator('[data-clip="start"]')
    const rect = await start.boundingBox()
    const px = rect.width / 64
    assert.ok(px > 8 && px < 10)
    const x = rect.x + rect.width * 0.5,
      y = rect.y + rect.height * 0.5
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + px * 16 + 6, y, { steps: 8 })
    await page.locator('.snap-guide').waitFor()
    await page.mouse.up()
    await page.locator('[data-clip="start"][data-start="16"]').waitFor()
    await page.keyboard.press('Control+z')
    await page.locator('[data-clip="start"][data-start="0"]').waitFor()
    const last = (count - 1) * step
    await page.locator('.timeline-scroll').evaluate((el) => (el.scrollLeft = el.scrollWidth))
    const far = page.locator('.marker[data-frame="' + last + '"]')
    await far.click()
    await stage(last)
    await page.keyboard.press('Shift+ArrowUp')
    await stage(last - step)
    const visible = await all.count()
    assert.ok(visible > 3 && visible < 80)
    await page.keyboard.press('Shift+z')
    await page.waitForFunction((n) => document.querySelectorAll('.marker').length === n, groups)
    Object.assign(checks, { last, visible, snap: 16 })
  }
  assert.deepEqual(errors, [])
  const results = { ...result, ...checks }
  writeFileSync(folder + '/dense-markers.json', JSON.stringify(results, null, 2))
  console.log('PASS dense-markers', results)
} finally {
  await browser.close()
}
