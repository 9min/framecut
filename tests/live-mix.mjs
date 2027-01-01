import { project } from './edit-kit.mjs'
import { tapPlayback } from './audio-tap.mjs'
import assert from 'node:assert/strict'
await project(
  'live-mix',
  async ({ page, click, btn, jump }) => {
    await click('클립 A.mp4')
    await jump(0)
    await tapPlayback(page)
    await page.evaluate(() => {
      const configure = VideoDecoder.prototype.configure
      window.opens = 0
      VideoDecoder.prototype.configure = function (c) {
        window.opens++
        return configure.call(this, c)
      }
    })
    await click('재생')
    const wait = async (f) =>
      page.waitForFunction((n) => Number(document.querySelector('.stage canvas').dataset.frame) >= n, f)
    const mute = btn('클립 음소거')
    await mute.scrollIntoViewIfNeeded()
    for (const frame of [4, 24, 53, 83, 113, 143]) {
      await wait(frame)
      await mute.evaluate((b) => b.click())
      assert.equal(await btn('일시 정지').count(), 1)
    }
    await wait(178)
    const data = await page.evaluate(() => {
      const { missed, drawn, starved, handoffs, switchMs, maxGap, underruns, audioHandoffs } =
        window.__fcStats()
      const peaks = [15, 45, 75, 105, 135, 165].map((f) => {
        const sample = window.originSample + 1600 * f
        return +Math.max(...window.timelinePcm.slice(sample, sample + 2400).map(Math.abs)).toFixed(3)
      })
      return {
        missed,
        drawn,
        starved,
        handoffs,
        audioHandoffs,
        switchMs,
        opens: window.opens,
        maxGap,
        underruns,
        peaks,
      }
    })
    const switchTimes = data.switchMs.slice().sort((a, b) => a - b)
    data.p50 = (switchTimes[2] + switchTimes[3]) / 2
    data.p95 = switchTimes.at(-1)
    if (process.env.FRAMECUT_RECHECK !== '1') {
      assert.equal(data.audioHandoffs, 6, JSON.stringify(data))
      assert.equal(data.opens, 1, JSON.stringify(data))
      assert.equal(data.underruns, 0, JSON.stringify(data))
      // Undo while a sound change is still preparing, then switch pictures.
      await mute.evaluate((b) => {
        b.click()
        document.body.dispatchEvent(
          new KeyboardEvent('keydown', { code: 'KeyZ', key: 'z', ctrlKey: true, bubbles: true }),
        )
      })
      await wait(190)
      assert.equal(await mute.getAttribute('aria-pressed'), 'false')
      await click('V1 켜기/끄기')
      await wait(214)
      const hidden = await page.evaluate(() => {
        const c = document.querySelector('.stage canvas')
        return [...c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data].slice(0, 3)
      })
      assert.ok(hidden.every((n) => n < 15))
      await click('V1 켜기/끄기')
      await wait(229)
      const resumed = await page.evaluate(() => [
        window.opens,
        window.__fcStats().audioHandoffs,
        window.__fcStats().canceled,
      ])
      assert.ok(resumed[0] >= 2 && resumed[1] === 6 && resumed[2] > 0, JSON.stringify(resumed))
    }
    await click('일시 정지')
    assert.equal(data.handoffs, 6, JSON.stringify(data))
    assert.ok(
      data.peaks.every((peak, i) => (i % 2 ? peak > 0.5 : peak < 0.001)),
      JSON.stringify(data),
    )
    return data
  },
  ['A'],
)
