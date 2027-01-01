import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
const folder = '.loop/evidence/' + (process.env.RUN || process.argv[2] || '001')
mkdirSync(folder, { recursive: true })
const b = await chromium.launch({ channel: 'chrome' })
try {
  const page = await b.newPage()
  const errors = []
  const metrics = []
  page.on('pageerror', (e) => errors.push(e.message))
  const measure = async (selector, width) => {
    const el = page.locator(selector)
    await el.waitFor()
    const check = await el.evaluate((node) => {
      const rect = node.getBoundingClientRect()
      return { left: rect.left, right: rect.right, overflow: node.scrollWidth - node.clientWidth }
    })
    metrics.push({ selector, width, ...check })
    writeFileSync(folder + '/screens.json', JSON.stringify({ metrics, errors }, null, 2))
    assert.ok(
      check.left >= -0.5 && check.right <= width + 0.5 && check.overflow <= 1,
      JSON.stringify(metrics.at(-1)),
    )
  }
  page.on('console', (e) => {
    if (e.type() === 'error') console.log(e.text().slice(0, 200))
  })
  await page.goto('http://127.0.0.1:5180/')
  await page.waitForSelector('canvas[data-frame]', { timeout: 8000 })
  await page.evaluate(() => document.fonts.ready)
  for (const [width, height] of [
    [1440, 900],
    [1280, 720],
    [1920, 1080],
    [390, 844],
    [1024, 768],
  ]) {
    await page.setViewportSize({ width, height })
    await page.reload()
    await page.waitForSelector('canvas[data-frame]')
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(250)
    await page.screenshot({ path: folder + '/app' + width + '.png' })
    await measure('.monitor header', width)
    await page.getByLabel('원본 프레임 찾기 (Shift+F)', { exact: true }).click()
    await page.waitForFunction(() => {
      const el = document.querySelector('dialog video')
      return el && !el.seeking && el.readyState >= 2 && el.getVideoPlaybackQuality().totalVideoFrames > 0
    })
    await measure('dialog[open]', width)
    if (width === 1920) {
      await page.mouse.move(2, 2)
      await page.locator('dialog').screenshot({ path: folder + '/match-guide.png' })
    }
    await page.keyboard.press('Escape')
    await page.locator('dialog').waitFor({ state: 'hidden' })
    await page.keyboard.press('Home')
    await page.keyboard.press('i')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('o')
    await page.keyboard.press("'")
    await page.locator('.zone-panel').waitFor()
    await page.getByLabel('A1 구간 편집', { exact: true }).uncheck()
    await measure('dialog[open]', width)
    await measure('.zone-list', width)
    if (width === 1920) await page.locator('dialog').screenshot({ path: folder + '/zone-guide.png' })
    await page.keyboard.press('Escape')
    await page.locator('dialog').waitFor({ state: 'hidden' })
  }
  assert.deepEqual(errors, [])
} finally {
  await b.close()
}
