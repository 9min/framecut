import { preview } from 'vite'
import { chromium } from 'playwright'
import { project } from './edit-kit.mjs'
import assert from 'node:assert/strict'

await project(
  'scopes',
  async ({ page, btn, click, shot, key, jump }) => {
    const panel = page.getByRole('region', { name: '영상 스코프' })
    const stamp = panel.locator('time')
    const reading = () => panel.locator('dd').evaluateAll((nodes) => nodes.map((n) => Number(n.textContent)))
    const waitForIndex = async (f) => panel.locator('time[data-frame-index="' + f + '"]').waitFor()
    await jump(0)
    await page.evaluate(() => {
      const send = Worker.prototype.postMessage,
        stop = Worker.prototype.terminate
      const stats = (window.scopeTest = { sent: 0, closed: 0, peak: 0 })
      const active = new Set()
      Worker.prototype.postMessage = function (data, ...args) {
        if (data?.image instanceof ImageBitmap && data.mode) {
          active.add(this)
          stats.sent++
          stats.peak = Math.max(stats.peak, active.size)
        }
        return send.call(this, data, ...args)
      }
      Worker.prototype.terminate = function () {
        if (active.delete(this)) stats.closed++
        return stop.call(this)
      }
    })
    const report = () => page.evaluate(() => window.scopeTest)
    await click('영상 스코프')
    await waitForIndex(0)
    const first = await reading()
    assert.ok(first[2] > first[1] && first[1] > first[0])
    await shot('-waveform')
    const frame = async () =>
      panel.locator('canvas').evaluate((c) => {
        const ctx = c.getContext('2d')
        const pixels = ctx.getImageData(0, 0, c.width, c.height).data
        let lit = 0
        for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) lit++
        return lit
      })
    const verify = async () => {
      await stamp.waitFor()
      assert.ok(await panel.evaluate((p) => p.scrollWidth <= p.clientWidth + 1))
      assert.ok(await page.locator('.library nav').evaluate((p) => p.scrollWidth <= p.clientWidth + 1))
      assert.ok((await frame()) > 5)
    }
    await verify()
    for (const [label, name] of [
      ['RGB 퍼레이드', 'parade'],
      ['히스토그램', 'histogram'],
      ['벡터스코프', 'vectorscope'],
    ]) {
      await click(label)
      await panel.getByRole('img', { name: label + ' 그래프' }).waitFor()
      await waitForIndex(0)
      await verify()
      assert.deepEqual(await reading(), first)
      await shot('-' + name)
    }
    const idle = await report()
    await page.waitForTimeout(280)
    assert.deepEqual(await report(), idle)
    await jump(90)
    await waitForIndex(90)
    await page.setViewportSize({ width: 1024, height: 680 })
    await verify()
    const visiblePlot = await panel.evaluate(
      (p) =>
        p.querySelector('.scope-plot').getBoundingClientRect().bottom <= p.getBoundingClientRect().bottom,
    )
    assert.equal(visiblePlot, true)
    await shot('-narrow')
    await page.setViewportSize({ width: 1440, height: 900 })
    await key('Shift+p')
    await click('재생')
    await page.waitForFunction(() => window.__fcStats().drawn >= 120)
    const during = await report()
    await click('일시 정지')
    const head = await page.locator('.stage canvas[data-frame]').getAttribute('data-frame')
    await waitForIndex(head)
    const stats = await page.evaluate(() => {
      const { drawn, missed, starved, underruns, rate, maxGap } = window.__fcStats()
      return { drawn, missed, starved, underruns, rate, maxGap }
    })
    assert.equal(stats.rate, 60)
    assert.equal(stats.underruns, 0)
    assert.ok(during.sent - idle.sent >= 8 && during.sent - idle.sent <= 25)
    assert.equal(during.peak, 1)
    await key('Shift+c')
    await panel.waitFor({ state: 'detached' })
    const stopped = await report()
    assert.equal(stopped.closed, 4)
    await jump(30)
    await page.waitForTimeout(250)
    assert.deepEqual(await report(), stopped)
    await key('Shift+c')
    await waitForIndex(30)
    await click('스코프 닫기')
    assert.equal(await page.locator('.tracks.razor').count(), 0)
    await btn('A.mp4 미리보기').waitFor()
    return { first, stats, stopped }
  },
  ['A'],
)

// The production bundle loads both the panel and its worker on first use.
const folder = '.loop/evidence/' + (process.env.RUN || 'local')
const server = await preview({ preview: { host: '127.0.0.1', port: 5197, strictPort: true } })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 944 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(6500)
  await page.addInitScript(() => {
    window.scopeStarts = 0
    window.Worker = class extends Worker {
      constructor(url, ...rest) {
        if (String(url).includes('scopes.worker-') && ++window.scopeStarts === 1) throw Error('offline')
        super(url, ...rest)
      }
    }
  })
  await page.goto('http://127.0.0.1:5197')
  await page.locator('.stage canvas[data-frame]').waitFor()
  assert.equal(await page.evaluate(() => window.scopeStarts), 0)
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  await click('영상 스코프')
  await click('다시 시도')
  await page.locator('.video-scopes time[data-frame-index]').waitFor()
  assert.equal(await page.evaluate(() => window.scopeStarts), 2)
  await click('RGB 퍼레이드')
  await click('클립 Glacier Creek.mp4')
  await page.locator('.video-scopes canvas[width="384"]').waitFor()
  await click('재생 위치')
  await page.getByLabel('재생 위치', { exact: true }).fill('11')
  await page.keyboard.press('Enter')
  await page.locator('.video-scopes time[data-frame-index="330"]').waitFor()
  await page.screenshot({ path: folder + '/scopes-studio.png' })
  await click('스코프 닫기')
  await page.locator('.video-scopes').waitFor({ state: 'detached' })
  assert.deepEqual(errors, [])
  console.log('PASS scopes · static worker, first load blocked, retry and seek')
} finally {
  await browser.close()
  await server.close()
}
