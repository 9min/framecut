import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'
import { uhdSources } from './uhd-fixture.mjs'
await project(
  'proxy-multicam',
  async ({ page, click, btn, key, jump, shot }) => {
    page.setDefaultTimeout(15000)
    await click('프록시 관리')
    await page.getByLabel('UHD-B.mp4 프록시').uncheck()
    await click('1개 프록시 만들기')
    await page.getByText('준비됨 1 / 2').waitFor()
    await page.getByLabel('UHD-B.mp4 프록시').check()
    // Allow the real encoder to finish. Deliver its completion notification
    // at a known point in a second monitor's playback.
    await page.evaluate(() => {
      const send = Worker.prototype.postMessage
      Worker.prototype.postMessage = function (data, ...extra) {
        if (data?.handle && data.asset?.name === 'UHD-B.mp4') {
          const handler = this.onmessage
          this.onmessage = (e) => {
            if (e.data.done) window.finishProxy = () => handler.call(this, e)
            else handler.call(this, e)
          }
        }
        return send.call(this, data, ...extra)
      }
    })
    await click('1개 프록시 만들기')
    await click('편집 계속하기')
    await click('클립 UHD-A.mp4')
    await jump(0)
    await key('Shift+m')
    await page.locator('.cam-grid canvas[data-frame="0"]').waitFor()
    await page.waitForFunction(() => !!window.finishProxy)
    await page.evaluate(async () => {
      const { Monitor } = await import(
        performance.getEntriesByType('resource').find((r) => new URL(r.name).pathname === '/src/playback.ts')
          .name
      )
      const play = Monitor.prototype.play
      window.starts = 0
      Monitor.prototype.play = function (...a) {
        window.starts++
        window.cameras = this
        return play.apply(this, a)
      }
    })
    const frame = () => page.evaluate(() => Number(document.querySelector('.cam-grid canvas').dataset.frame))
    const until = (f) =>
      page.waitForFunction((n) => Number(document.querySelector('.cam-grid canvas').dataset.frame) >= n, f, {
        timeout: 5500,
      })
    await click('멀티캠 재생')
    await until(8)
    const during = await frame()
    await page.evaluate(() => window.finishProxy())
    await until(24)
    await key('2')
    await page.locator('canvas[data-camera="2"]').waitFor()
    await until(48)
    const result = await page.evaluate(() => {
      const { drawn, missed, starved, underruns, maxGap } = window.cameras.stats
      return {
        active: window.cameras.running,
        starts: window.starts,
        proxies: Object.keys(window.cameras.bank.proxy.files).length,
        retired: window.__fcCache().retired,
        drawn,
        missed,
        starved,
        underruns,
        maxGap,
      }
    })
    await shot()
    console.log('swap', result)
    assert.equal(result.proxies, 2)
    assert.equal(result.retired, 1)
    assert.equal(result.active, true)
    assert.equal(result.starts, 1)
    assert.equal(result.underruns, 0)
    await key('Space')
    await btn('멀티캠 재생').waitFor()
    await page.waitForFunction(() => !window.__fcCache().retired)
    await until(48)
    const after = await frame()
    assert.ok(after >= 48 && after < 240)
    const output = await page.locator('canvas[data-camera="2"]').evaluate((canvas) => {
      const ctx = canvas.getContext('2d')
      let code = 0
      for (let bit = 0; bit < 10; bit++)
        if (ctx.getImageData(20 + bit * 27, 20, 1, 1).data[0] > 200) code += 2 ** bit
      return { code, position: Number(canvas.dataset.position) }
    })
    assert.equal(output.code, 512 + after)
    assert.equal(output.position, after)
    return { during, after, output, ...result, cleared: true }
  },
  uhdSources(),
)
