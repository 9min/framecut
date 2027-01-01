import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { mkdirSync, writeFileSync } from 'node:fs'
const folder = '.loop/evidence/' + (process.env.RUN || 'local')
mkdirSync(folder, { recursive: true })
const server = await preview({ preview: { host: '127.0.0.1', port: 5198, strictPort: true } })
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(5400)
const btn = (name) => page.getByRole('button', { name, exact: true })
const click = (name) => btn(name).click()
const press = (key) => page.keyboard.press(key)
const offline = new Set(['overlay', 'selection-ui', 'shortcuts'])
const lazy = {}
await page.route(/\/assets\/(shortcuts|overlay|selection-ui)-[^/]+\.js(?:\?.*)?$/, async (route) => {
  const name = route
    .request()
    .url()
    .match(/\/assets\/(shortcuts|overlay|selection-ui)-/)[1]
  lazy[name] = (lazy[name] ?? 0) + 1
  if (offline.has(name)) return route.abort('internetdisconnected')
  await route.continue()
})
try {
  await page.goto('http://127.0.0.1:5198')
  await page.waitForSelector('canvas[data-frame]')
  assert.deepEqual(lazy, {})
  const before = await page.locator('.clip').count()
  await press('/')
  await btn('다시 시도').waitFor()
  offline.delete('shortcuts')
  await click('다시 시도')
  const input = page.getByLabel('단축키 검색', { exact: true })
  const results = page.locator('.key-results>div')
  await input.waitFor()
  const count = await results.count()
  assert.ok(count >= 65)
  assert.ok(await input.evaluate((el) => el === document.activeElement))
  await input.fill('배속')
  assert.equal(await results.count(), 2)
  await input.fill('Ctrl+Shift+G')
  await results.getByText('그룹 해제', { exact: true }).waitFor()
  assert.equal(await results.count(), 1)
  await input.fill('⌘⇧G')
  assert.equal(await results.count(), 1)
  await input.fill('Y')
  assert.equal(await results.count(), 1)
  await input.fill('rate stretch')
  await results.getByText('속도 조절 도구', { exact: true }).waitFor()
  await input.fill('????')
  assert.equal(await results.count(), 0)
  await click('단축키 검색 지우기')
  const dialog = page.getByRole('dialog', { name: '키보드 단축키' })
  const tab = (name) => dialog.getByRole('button', { name, exact: true }).click()
  await tab('멀티캠')
  assert.equal(await results.count(), 12)
  await results.getByText('마이크 미리 듣기', { exact: true }).waitFor()
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations === 1)
        .map((a) => a.finished.catch(() => {})),
    ),
  )
  await page.screenshot({ path: folder + '/shortcuts.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(
    await dialog.evaluate((el) =>
      [el, ...el.querySelectorAll('.key-help,.key-results,.key-results>div')].every(
        (x) => x.scrollWidth <= x.clientWidth + 1,
      ),
    ),
  )
  await page.screenshot({ path: folder + '/shortcuts-mobile.png' })
  await page.setViewportSize({ width: 1440, height: 900 })
  await click('키로 찾기')
  await press('Shift+c')
  await results.getByText('영상 스코프', { exact: true }).waitFor()
  assert.equal(await page.locator('.tracks.razor').count(), 0)
  await press('Control+Shift+g')
  await results.getByText('그룹 해제', { exact: true }).waitFor()
  await press('9')
  assert.equal(await results.count(), 0)
  await press('Delete')
  await results.getByText('전환점 삭제', { exact: true }).waitFor()
  assert.equal(await page.locator('.clip').count(), before)
  await press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await press('h')
  await btn('화면 도구 다시 시도').waitFor()
  offline.delete('overlay')
  await click('화면 도구 다시 시도')
  await page.locator('.safety').waitFor()
  await press('h')
  await btn('클립 Golden Hour.mp4').click()
  await btn('클립 구름을 지나').click({ modifiers: ['Shift'] })
  await btn('그룹 속성 다시 시도').waitFor()
  offline.delete('selection-ui')
  await click('그룹 속성 다시 시도')
  await btn('하나로 묶기').waitFor()
  assert.equal(await page.locator('.clip.selected').count(), 2)
  await click('단축키')
  await input.waitFor()
  assert.equal(await results.count(), count)
  await press('Escape')
  assert.equal(await page.locator('.clip').count(), before)
  assert.ok(Object.values(lazy).every((n) => n >= 2))
  assert.deepEqual(errors, [])
  writeFileSync(folder + '/shortcuts.json', JSON.stringify({ count, lazy, errors }, null, 2))
  console.log('PASS shortcuts', { count, lazy })
} catch (e) {
  await page.screenshot({ path: folder + '/shortcuts-fail.png' })
  console.log('errors', errors, 'network', lazy)
  throw e
} finally {
  await browser.close()
  await server.close()
}
