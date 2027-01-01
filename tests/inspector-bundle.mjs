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
  // With a separate stylesheet the browser can preload the script and
  // retry the import while awaiting CSS. Keep the connection offline until
  // the user sees the error and requests a retry.
  let requests = 0,
    offline = true
  await page.route(path, async (route) => {
    requests++
    if (offline) return route.abort('internetdisconnected')
    await delayed
    return route.continue()
  })
  const fields = { 'titles-ui': 0, 'pair-ui': 0 }
  let restricted = true
  await page.route(/\/assets\/(titles-ui|pair-ui)-[^/]+\.js(\?.*)?$/, (route) => {
    const name = route.request().url().includes('/titles-ui-') ? 'titles-ui' : 'pair-ui'
    fields[name]++
    return restricted ? route.abort('internetdisconnected') : route.continue()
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
  const failedRequests = requests
  assert.ok(failedRequests >= 1)
  offline = false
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
  assert.equal(requests, failedRequests + 1)
  assert.equal(await clips.count(), count)
  assert.deepEqual(fields, { 'titles-ui': 0, 'pair-ui': 0 })
  const recover = async (module, loaded) => {
    await page.locator('.inspector [role="alert"]').waitFor()
    const skipped = fields[module]
    assert.ok(skipped >= 1)
    restricted = false
    await click('다시 시도')
    await loaded.waitFor()
    assert.equal(fields[module], skipped + 1)
    restricted = true
  }
  await page.locator('.T1 .clip').first().click()
  await recover('titles-ui', page.locator('.title-styles'))
  assert.equal(fields['pair-ui'], 0)
  await page.locator('input[type=file][multiple]').setInputFiles('.loop/media/A.mp4')
  await click('클립 A.mp4')
  assert.equal(fields['pair-ui'], 0)
  await click('오디오 분리')
  await recover('pair-ui', page.getByRole('button', { name: '오디오 다시 합치기', exact: true }))
  await click('오디오 다시 합치기')
  assert.equal(await clips.count(), count + 1)
  let reviewRequests = 0
  await page.route(/\/assets\/shuttle-[^/]+\.js(\?.*)?$/, (route) => {
    reviewRequests++
    return restricted ? route.abort('internetdisconnected') : route.continue()
  })
  const stop = page.getByRole('button', { name: '셔틀 재생 정지' })
  await page.keyboard.press('Home')
  await page.locator('.stage canvas[data-frame="0"]').waitFor()
  await page.keyboard.press('j')
  await page.getByText(/셔틀 재생을 열지 못했습니다/).waitFor()
  await page.getByRole('button', { name: '재생', exact: true }).waitFor()
  assert.equal(reviewRequests, 1)
  assert.equal(await stop.count(), 0)
  restricted = false
  await page.keyboard.press('j')
  await stop.waitFor()
  await page.waitForFunction(() => Number(document.querySelector('.stage canvas').dataset.frame) > 30)
  await page.keyboard.press('k')
  await page.getByRole('button', { name: '재생', exact: true }).waitFor()
  assert.equal(reviewRequests, 2)
  let stepRequests = 0
  await page.route(/\/assets\/stepping-[^/]+\.js(\?.*)?$/, (route) => {
    stepRequests++
    return stepRequests === 1 ? route.abort('internetdisconnected') : route.continue()
  })
  await page.keyboard.press('Home')
  await page.locator('.stage canvas[data-frame="0"]').waitFor()
  for (const f of [1, 2, 3]) {
    await page.keyboard.press('ArrowRight')
    await page.locator('.stage canvas[data-frame="' + f + '"]').waitFor()
  }
  assert.equal(stepRequests, 2)
  assert.equal(await clips.count(), count + 1)
  assert.deepEqual(errors, [])
  const metrics = {
    fields,
    reviewRequests,
    stepRequests,
    startupRequests: 0,
    requests,
    failedRequests,
    failures: 5,
    sections: 5,
    clips: count,
    draft: true,
  }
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
