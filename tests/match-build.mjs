import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'
const server = await preview({ preview: { host: '127.0.0.1', port: 5308, strictPort: true } })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  let ui = 0,
    worker = 0,
    paused
  let resume
  const stall = new Promise((r) => (paused = r))
  const ready = new Promise((r) => (resume = r))
  let blockUI = true,
    blockWorker = true
  await page.route(/\/assets\/match-color-ui-[^/]+\.js(?:\?.*)?$/, async (route) => {
    ui++
    if (blockUI) return route.abort('internetdisconnected')
    await route.continue()
  })
  await page.route(/\/assets\/match-analysis-[^/]+\.js(?:\?.*)?$/, async (route) => {
    worker++
    if (blockWorker) return route.abort('internetdisconnected')
    if (worker === 3) {
      paused()
      await ready
    }
    await route.continue()
  })
  await page.goto('http://127.0.0.1:5308')
  await page.locator('.stage canvas[data-frame]').waitFor()
  await click('클립 Dolomites.mp4')
  await page.waitForFunction(() => {
    const frame = Number(document.querySelector('.stage canvas')?.dataset.frame)
    return frame > 30 && frame < 145
  })
  await page.keyboard.press('Shift+b')
  await click('클립 Cloud Peak.mp4')
  await page.waitForFunction(() => {
    const frame = Number(document.querySelector('.stage canvas')?.dataset.frame)
    return frame > 480 && frame < 586
  })
  assert.equal(ui + worker, 0)
  await click('기준 화면에 색 맞추기')
  await page.getByText('도구를 열 수 없습니다', { exact: true }).waitFor()
  blockUI = false
  await click('다시 시도')
  await page.locator('.match-color .match-wait').waitFor()
  await page.getByRole('button', { name: '다시 시도' }).waitFor()
  assert.equal(worker, 1)
  blockWorker = false
  await click('다시 시도')
  const result = page.getByLabel('추천 보정')
  await result.waitFor()
  await click('노출만')
  await Promise.race([
    stall,
    page.waitForTimeout(4500).then(() => {
      throw Error('worker did not run')
    }),
  ])
  await page.getByLabel('이전 보정', { exact: true }).waitFor()
  assert.equal(await page.getByRole('button', { name: '색 맞춤 적용' }).isEnabled(), false)
  await page.keyboard.press('Escape')
  resume()
  await page.locator('dialog').waitFor({ state: 'hidden' })
  await click('기준 화면에 색 맞추기')
  await result.waitFor()
  await click('취소')
  assert.deepEqual(errors, [])
  assert.ok(ui >= 2 && worker === 4)
  console.log('PASS match-build', { ui, worker, recovered: true, canceled: true })
} finally {
  await browser.close()
  await server.close()
}
