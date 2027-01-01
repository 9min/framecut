import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
const folder = '.loop/evidence/' + (process.env.RUN || process.argv[2] || '001')
mkdirSync(folder, { recursive: true })
const b = await chromium.launch({ channel: 'chrome' })
try {
  const page = await b.newPage()
  page.on('pageerror', (e) => console.log('error', e.message))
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
  ]) {
    await page.setViewportSize({ width, height })
    await page.reload()
    await page.waitForSelector('canvas[data-frame]')
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(250)
    await page.screenshot({ path: folder + '/app' + width + '.png' })
  }
} finally {
  await b.close()
}
