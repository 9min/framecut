import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'
import { tapPlayback } from './audio-tap.mjs'
await project(
  'late-audio',
  async ({ page, btn, click, jump }) => {
    await click('클립 A.mp4')
    await jump(0)
    await tapPlayback(page)
    await page.evaluate(async () => {
      const path = performance
        .getEntriesByType('resource')
        .find((r) => new URL(r.name).pathname === '/src/play-queue.ts')
      const { PlayQueue } = await import(path.name)
      const initial = PlayQueue.prototype.prepare
      window.late = false
      PlayQueue.prototype.prepare = async function (...args) {
        const real = initial.apply(this, args)
        if (!this.ownsVideo && window.late) {
          window.late = false
          await Promise.all([real, new Promise((resolve) => setTimeout(resolve, 66))])
        } else await real
      }
    })
    const wait = (f) =>
      page.waitForFunction((n) => Number(document.querySelector('.stage canvas').dataset.frame) >= n, f)
    await click('재생')
    const mute = btn('클립 음소거')
    await wait(25)
    await mute.evaluate((b) => b.click())
    await wait(67)
    await mute.evaluate((b) => {
      window.late = true
      b.click()
    })
    await wait(112)
    const stats = await page.evaluate(() => {
      const { movedAudio, handoffs, audioHandoffs, retries, underruns, missed, starved, switchMs } =
        window.__fcStats()
      const pulse = [15, 45, 75, 105].map((f) => {
        const start = window.originSample + 1600 * f
        const block = window.timelinePcm.slice(start, start + 2400)
        let e = 0,
          t = 0
        for (let i = 0; i < block.length; i++) {
          e += block[i] ** 2
          t += i * block[i] ** 2
        }
        return { peak: Math.max(...block.map(Math.abs)), center: e ? t / e : null }
      })
      return { pulse, movedAudio, handoffs, audioHandoffs, retries, underruns, missed, starved, switchMs }
    })
    await click('일시 정지')
    assert.equal(stats.movedAudio, 1, JSON.stringify(stats))
    assert.equal(stats.retries, 0)
    assert.equal(stats.audioHandoffs, 2)
    assert.equal(stats.underruns, 0)
    for (const [i, packet] of stats.pulse.entries()) {
      if (i === 1) assert.ok(packet.peak < 0.001)
      else assert.ok(packet.peak > 0.6 && Math.abs(packet.center - 1200) < 100, JSON.stringify(stats))
    }
    return stats
  },
  ['A'],
)
