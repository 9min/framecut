import { tapPlayback } from './audio-tap.mjs'
import { project } from './edit-kit.mjs'
import assert from 'node:assert/strict'
await project(
  'loop',
  async ({ page, click, btn, key, jump, shot }) => {
    await jump(8)
    await key('i')
    await jump(23)
    await key('o')
    await click('반복 재생')
    await tapPlayback(page)
    await page.evaluate(() => {
      window.sequence = []
      const frames = new Set(),
        players = new Set()
      let made = 0,
        started = 0
      const capture = OffscreenCanvas.prototype.transferToImageBitmap
      OffscreenCanvas.prototype.transferToImageBitmap = function () {
        const bitmap = capture.call(this)
        made++
        frames.add(bitmap)
        return bitmap
      }
      const release = ImageBitmap.prototype.close
      ImageBitmap.prototype.close = function () {
        frames.delete(this)
        return release.call(this)
      }
      const start = AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start = function (...args) {
        started++
        players.add(this)
        return start.apply(this, args)
      }
      const disconnect = AudioBufferSourceNode.prototype.disconnect
      AudioBufferSourceNode.prototype.disconnect = function (...args) {
        players.delete(this)
        return disconnect.apply(this, args)
      }
      window.resources = () => ({ made, started, frames: frames.size, players: players.size })
      const canvas = document.querySelector('.stage canvas')
      new MutationObserver(() => {
        const frame = Number(canvas.dataset.frame)
        if (!Number.isInteger(frame)) return
        const ctx = canvas.getContext('2d')
        let code = 0
        for (let i = 0; i < 10; i++)
          if (
            ctx.getImageData(((10 + i * 13.5) * canvas.width) / 240, (10 * canvas.height) / 135, 1, 1)
              .data[1] > 128
          )
            code += 1 << i
        window.sequence.push({ frame, t: performance.now(), code })
      }).observe(canvas, { attributes: true, attributeFilter: ['data-frame'] })
    })
    await click('재생')
    await page.waitForFunction(() => window.sequence.filter((s) => s.frame === 8).length >= 7, null, {
      timeout: 10000,
    })
    await click('일시 정지')
    const main = await page.evaluate(() => {
      const seq = window.sequence
      const peaks = []
      const intervals = []
      let start = 0,
        power = 0,
        sum = 0
      for (let i = 0; i < window.timelinePcm.length; i++) {
        const e = window.timelinePcm[i] ** 2
        if (e > 0.001) {
          if (start && i - start > 4000) {
            peaks.push(sum / power)
            sum = power = start = 0
          }
          if (!start) start = i
          power += e
          sum += e * i
        }
      }
      if (power) peaks.push(sum / power)
      for (let i = 1; i < peaks.length; i++) intervals.push(Math.round(peaks[i] - peaks[i - 1]))
      const gaps = seq.slice(1).map((s, i) => s.t - seq[i].t)
      return {
        intervals,
        maxGap: Math.max(...gaps),
        frames: seq.length,
        wrong: seq.filter((s) => s.frame !== s.code || s.frame < 8 || s.frame >= 23).length,
        cycles: window.__fcStats().cycles,
      }
    })
    console.log('repeat', main)
    assert.equal(main.wrong, 0)
    assert.ok(
      main.intervals.length >= 5 && main.intervals.every((x) => Math.abs(x - 24000) <= 1),
      JSON.stringify(main),
    )
    assert.ok(main.maxGap < 90)
    await shot()
    await jump(15)
    await key('i')
    await jump(16)
    await key('o')
    await page.evaluate(() => {
      window.sequence = []
      window.originSample = undefined
    })
    await click('재생')
    await page.waitForFunction(() => window.__fcStats().cycles >= 21)
    const tiny = await page.evaluate(() => {
      const pcm = window.timelinePcm,
        base = window.originSample
      let error = 0,
        power = 0
      for (let i = 0; i < 1600; i++) {
        power += pcm[base + i] ** 2
        for (let k = 1; k < 18; k++)
          error = Math.max(error, Math.abs(pcm[base + i] - pcm[base + i + 1600 * k]))
      }
      const stats = window.__fcStats()
      return {
        error,
        power,
        cycles: stats.cycles,
        underruns: stats.underruns,
        wrong: window.sequence.filter((s) => s.code !== 15 || s.frame !== 15).length,
      }
    })
    console.log('one frame', tiny)
    assert.equal(tiny.wrong, 0)
    assert.equal(tiny.underruns, 0)
    assert.ok(tiny.error < 0.0001 && tiny.power > 10)
    await click('V1 켜기/끄기')
    await page.waitForFunction(() => window.__fcStats().handoffs >= 1 && window.sequence.at(-1).code === 0)
    await btn('일시 정지').waitFor()
    await click('V1 켜기/끄기')
    await page.waitForFunction(() => window.__fcStats().handoffs >= 2 && window.sequence.at(-1).code === 15)
    await click('반복 재생')
    await page.waitForFunction(() => Number(document.querySelector('.stage canvas').dataset.frame) >= 24)
    await click('일시 정지')
    await jump(3)
    await key('i')
    await jump(68)
    await key('o')
    await jump(62)
    await click('반복 재생')
    await page.evaluate(() => {
      window.sequence = []
      window.originSample = undefined
    })
    await click('재생')
    await page.waitForFunction(
      () =>
        window.__fcStats().cycles >= 2 && Number(document.querySelector('.stage canvas').dataset.frame) > 21,
    )
    await click('일시 정지')
    const longer = await page.evaluate(() => {
      const centers = [18, 48, 83].map((f) => {
        const i0 = window.originSample + f * 1600
        let energy = 0,
          sum = 0
        for (let j = -1000; j < 3400; j++) {
          const v = window.timelinePcm[i0 + j] ** 2
          energy += v
          sum += v * j
        }
        return Math.round(sum / energy)
      })
      return {
        centers,
        wrong: window.sequence.filter((s) => s.frame < 3 || s.frame >= 68 || s.frame !== s.code).length,
        underruns: window.__fcStats().underruns,
      }
    })
    assert.equal(longer.wrong, 0)
    assert.equal(longer.underruns, 0)
    assert.ok(
      longer.centers.every((x) => Math.abs(x - 1200) < 6),
      JSON.stringify(longer),
    )
    await page.waitForFunction(() => !window.resources().frames && !window.resources().players)
    const resources = await page.evaluate(() => window.resources())
    assert.ok(resources.made >= 3 && resources.started >= 4, JSON.stringify(resources))
    return { ...main, tiny, longer, resources }
  },
  ['A'],
)
