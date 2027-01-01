import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { mkdirSync, writeFileSync } from 'node:fs'
const dir = '.loop/evidence/' + (process.env.RUN || 'local')
mkdirSync(dir, { recursive: true })
const server = await preview({ preview: { host: '127.0.0.1', port: 5195, strictPort: true } })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(5000)
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  let count = 0
  await page.route(/\/assets\/tracks-ui-[^/]+\.js(\?.*)?$/, async (route) => {
    if (++count === 1) return route.abort('internetdisconnected')
    await route.continue()
  })
  let release
  const barrier = new Promise((r) => (release = r))
  let assistant = 0
  await page.route(/\/assets\/assistant-[^/]+\.js(\?.*)?$/, async (route) => {
    assistant++
    await barrier
    await route.continue()
  })
  await page.goto('http://127.0.0.1:5195')
  await page.locator('.stage canvas[data-frame]').waitFor()
  assert.equal(assistant + count, 0)
  const labels = () => page.locator('.V1 .clip').count()
  const before = await labels()
  await page.keyboard.press('s')
  await page.waitForFunction((n) => document.querySelectorAll('.V1 .clip').length === n + 1, before)
  await page.locator('.saved[title="저장됨"]').waitFor()
  await click('트랙 관리')
  await page.getByText('도구를 열 수 없습니다', { exact: true }).waitFor()
  await page.screenshot({ path: dir + '/panels-offline.png' })
  assert.equal(await labels(), before + 1)
  await click('다시 시도')
  await page.locator('.track-panel').waitFor()
  await click('오디오 트랙 추가')
  await click('닫기')
  await page.locator('.lane.A2').waitFor()
  await click('트랙 관리')
  await page.locator('.track-panel').waitFor()
  await click('닫기')
  assert.equal(count, 2)
  await page.keyboard.press('Control+k')
  await page.getByText('도구를 여는 중', { exact: true }).waitFor()
  await click('닫기')
  const loaded = page.waitForResponse(/\/assets\/assistant-.*\.js/)
  release()
  await loaded
  await click('실행 취소')
  await page.locator('.lane.A2').waitFor({ state: 'detached' })
  assert.equal(await page.locator('.assistant').count(), 0)
  assert.equal(await labels(), before + 1)
  await page.keyboard.press('Control+k')
  await page.locator('.assistant-body').waitFor()
  await click('명령 닫기')
  assert.equal(assistant, 1)
  assert.deepEqual(errors, [])
  const summary = { before, after: await labels(), count, assistant, errors }
  writeFileSync(dir + '/panels.json', JSON.stringify(summary, null, 2))
  console.log('PASS lazy panels', summary)
} finally {
  await browser.close()
  await server.close()
}
