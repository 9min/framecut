import assert from 'node:assert/strict'
import { tapPlayback } from './audio-tap.mjs'
import { project } from './edit-kit.mjs'
await project('camera-listen', async ({ page, click, btn, key, jump, shot }) => {
  await click('클립 B.mp4')
  await key('Delete')
  await click('클립 A.mp4')
  await jump(0)
  await tapPlayback(page)
  await key('Shift+m')
  const wait = (f) => page.locator('.cam-grid canvas[data-frame="' + f + '"]').waitFor()
  await wait(0)
  await page.evaluate(async () => {
    const { Monitor } = await import(
      performance.getEntriesByType('resource').find((r) => new URL(r.name).pathname === '/src/playback.ts')
        .name
    )
    const play = Monitor.prototype.play
    window.plays = 0
    Monitor.prototype.play = function (...args) {
      window.plays++
      window.cams = this
      return play.apply(this, args)
    }
  })

  const after = (f) =>
    page.waitForFunction((n) => +document.querySelector('.cam-grid canvas').dataset.frame >= n, f)
  await page.setViewportSize({ width: 390, height: 710 })
  const panel = page.locator('.camera-room')
  assert.ok(await panel.evaluate((n) => n.scrollWidth <= n.clientWidth + 1))
  await shot('-narrow')
  await page.setViewportSize({ width: 1440, height: 900 })
  await click('멀티캠 재생')
  await after(25)
  await key('Alt+2')
  assert.equal(await btn('2번 마이크 미리 듣기').getAttribute('aria-pressed'), 'true')
  await after(54)
  await key('Alt+0')
  await after(84)
  await key('2')
  await click('컷 따라')
  await after(114)
  await key('1')
  await after(144)
  await key('2')
  await after(174)
  await click('1번 마이크 미리 듣기')
  await after(206)
  await click('멀티캠 정지')
  await page.locator('canvas[data-camera="2"]').waitFor()
  await shot()
  const state = await page.evaluate(() => {
    const { handoffs, audioHandoffs, missed, underruns, starved, maxGap } = window.cams.stats
    const tones = Array.from({ length: 7 }, (_, i) => {
      const start = window.originSample + 48000 * i + 24000
      const pcm = window.timelinePcm.slice(start, start + 2400)
      const amplitude = (hz) => {
        let x = 0,
          y = 0
        for (let j = 0; j < pcm.length; j++) {
          const ph = (j * 2 * Math.PI * hz) / 48000
          x += pcm[j] * Math.cos(ph)
          y += pcm[j] * Math.sin(ph)
        }
        return Math.hypot(x, y)
      }
      const a = amplitude(700),
        b = amplitude(1100)
      return a > 240 && b < 10 ? 1 : b > 240 && a < 10 ? 2 : Math.max(...pcm.map(Math.abs)) < 0.001 ? 0 : -1
    })
    return { plays: window.plays, handoffs, audioHandoffs, missed, underruns, starved, maxGap, tones }
  })
  assert.deepEqual(state.tones, [1, 2, 0, 2, 1, 2, 1])
  assert.equal(state.plays, 1)
  assert.equal(state.audioHandoffs, 6)
  assert.equal(state.underruns, 0)
  await click('타임라인에 적용')
  await page.locator('.V1 .clip').nth(3).waitFor()
  assert.equal(await page.locator('.V1 .clip').count(), 4)
  assert.equal(await page.locator('.V1 [data-mic]').count(), 0)
  assert.equal(await page.locator('.A1 .clip').count(), 0)
  return state
})
