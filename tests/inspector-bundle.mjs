import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { mkdirSync, writeFileSync } from 'node:fs'

const folder = '.loop/evidence/' + (process.env.RUN || 'local')
mkdirSync(folder, { recursive: true })
const server = await preview({ preview: { host: '127.0.0.1', port: 5197, strictPort: true } })
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
let release
const delayed = new Promise((r) => (release = r))
const path = /\/assets\/inspector-fields-[^/]+\.js(\?.*)?$/
try {
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(5000)
  let requests = 0
  await page.route(path, async (route) => {
    if (++requests === 1) return route.abort('internetdisconnected')
    await delayed
    return route.continue()
  })
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  await page.goto('http://127.0.0.1:5197')
  await page.locator('.stage canvas[data-frame]').waitFor()
  const clips = page.locator('.V1 .clip')
  const count = await clips.count()
  await clips.first().click()
  const grades = page.locator('.grades summary')
  await grades.waitFor()
  assert.equal(requests, 0)
  await grades.press('Enter')
  await page.locator('.grades [role=alert]').waitFor()
  assert.equal(await page.locator('dialog').count(), 0)
  await page.screenshot({ path: folder + '/inspector-fields-offline.png' })
  await click('다시 시도')
  await page.locator('.grades [role=status]').waitFor()
  await clips.nth(1).click()
  const loaded = page.waitForResponse(path)
  release()
  await loaded
  const input = page.getByLabel('색상 LUT', { exact: true })
  assert.equal(await input.count(), 0)
  await grades.click()
  await input.waitFor()
  await grades.click()
  const speed = page.locator('.retime summary')
  await speed.press('Enter')
  const rate = page.getByLabel('시작 속도', { exact: true })
  await rate.fill('125')
  await rate.press('Enter')
  await speed.click()
  await speed.click()
  assert.equal(await rate.inputValue(), '125')
  await clips.first().click()
  await speed.click()
  assert.equal(await rate.inputValue(), '100')
  await page.locator('.transition-ui summary').click()
  await page.locator('.transition-ui select').waitFor()
  await page.locator('.tone summary').click()
  await page.getByLabel('노출 값', { exact: true }).waitFor()
  await page.locator('.A1 .clip').first().click()
  await page.locator('.volume-ui summary').click()
  await page.locator('.volume-ui svg[role=img]').waitFor()
  assert.equal(requests, 2)
  assert.equal(await clips.count(), count)
  assert.deepEqual(errors, [])
  const metrics = { startupRequests: 0, requests, failures: 1, sections: 5, clips: count, draft: true }
  writeFileSync(folder + '/inspector-bundle.json', JSON.stringify(metrics, null, 2))
  console.log('PASS inspector-bundle', metrics)
} catch (error) {
  console.error(errors)
  await page.screenshot({ path: folder + '/inspector-fields-fail.png' })
  throw error
} finally {
  release()
  await browser.close()
  await server.close()
}
