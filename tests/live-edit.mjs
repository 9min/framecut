import { project } from './edit-kit.mjs'
import assert from 'node:assert/strict'
await project('live-edit', async ({ page, click, key, jump, btn, shot }) => {
  await click('클립 A.mp4')
  await jump(0)
  await page.evaluate(async () => {
    // Tap the actual sum routed to the output device. All branches pass through
    // the same observer, including any old audio inadvertently left scheduled.
    const ac = new AudioContext({ sampleRate: 48000 })
    await ac.resume()
    const url = URL.createObjectURL(
      new Blob(
        [
          `class Record extends AudioWorkletProcessor {
     process(input) {
       const channel=input[0][0]
       if(channel)this.port.postMessage({t:currentFrame,data:channel})
       return true
     }
   }
   registerProcessor('tap',Record)`,
        ],
        { type: 'text/javascript' },
      ),
    )
    await ac.audioWorklet.addModule(url)
    URL.revokeObjectURL(url)
    const tap = new AudioWorkletNode(ac, 'tap')
    const connect = AudioNode.prototype.connect
    tap.connect(ac.destination)
    window.timelinePcm = new Float32Array(ac.sampleRate * 10)
    tap.port.onmessage = ({ data: { t, data } }) => {
      if (t + data.length <= window.timelinePcm.length) window.timelinePcm.set(data, t)
    }
    window.AudioContext = class {
      constructor() {
        return ac
      }
    }
    AudioNode.prototype.connect = function (dest, ...args) {
      if (dest === ac.destination) connect.call(this, tap)
      return connect.call(this, dest, ...args)
    }
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (when, ...args) {
      window.originSample ??= Math.round(when * ac.sampleRate)
      return start.call(this, when, ...args)
    }
  })
  const sample = async () =>
    page.evaluate(() => {
      const c = document.querySelector('.stage canvas'),
        ctx = c.getContext('2d')
      const rgb = Array.from(ctx.getImageData(c.width * 0.4, c.height * 0.7, 1, 1).data)
      let code = 0
      for (let i = 0; i < 10; i++)
        if (ctx.getImageData(((10 + i * 13.5) * c.width) / 240, (10 * c.height) / 135, 1, 1).data[1] > 128)
          code += 1 << i
      return { frame: Number(c.dataset.frame), code, rgb }
    })
  const wait = (f) =>
    page.waitForFunction((n) => +document.querySelector('.stage canvas').dataset.frame >= n, f)
  const playing = async () => assert.equal(await btn('일시 정지').count(), 1, 'edit paused the live timeline')
  await click('재생')
  await wait(4)
  await key('Delete')
  await playing()
  await wait(22)
  const black = await sample()
  assert.ok(
    black.rgb.slice(0, 3).every((x) => x < 15),
    JSON.stringify(black),
  )
  await key('Control+z')
  await playing()
  await wait(36)
  const restored = await sample()
  assert.equal(restored.code, restored.frame)
  await wait(52)
  await key('w')
  await playing()
  await page.locator('.V1 .clip').nth(1).waitFor()
  const cut = await page
    .locator('.V1 .clip')
    .nth(1)
    .evaluate((el) => Number(el.dataset.start))
  await wait(65)
  const b = await sample()
  assert.ok(b.code >= 512, JSON.stringify(b))
  const offset = b.frame - (b.code - 512)
  assert.equal(offset, cut)
  assert.ok(offset >= 52 && offset <= 61, JSON.stringify({ offset, b }))
  await wait(offset + 20)
  await click('V1 켜기/끄기')
  await playing()
  await wait(offset + 50)
  const muted = await sample()
  assert.ok(muted.rgb.slice(0, 3).every((x) => x < 15))
  await click('V1 켜기/끄기')
  await wait(offset + 56)
  await key('Control+z')
  await key('Control+Shift+z')
  await wait(offset + 82)
  const final = await sample()
  assert.equal(final.code, 512 + final.frame - offset)
  const audio = await page.evaluate((offset) => {
    const read = (f) => {
      const start = window.originSample + f * 1600
      const block = window.timelinePcm.slice(start, start + 2400)
      let sum = 0,
        cross = 0,
        peak = 0,
        count = 0
      block.forEach((v, i) => {
        const e = v * v
        sum += e
        count += i * e
        if (i && v > 0 && block[i - 1] <= 0) cross++
        peak = Math.max(peak, Math.abs(v))
      })
      return { power: sum / 2400, peak, frequency: cross * 20, center: sum > 0 ? count / sum : null }
    }
    return [15, 45, offset + 15, offset + 45, offset + 75].map(read)
  }, offset)
  await click('일시 정지')
  const stats = await page.evaluate(() => {
    const { frames: _frames, seekMs: _seekMs, ...r } = window.__fcStats()
    return r
  })
  assert.ok(audio[0].peak < 0.001 && audio[3].peak < 0.001, JSON.stringify(audio))
  for (const [i, hz] of [
    [1, 700],
    [2, 1100],
    [4, 1100],
  ]) {
    assert.ok(audio[i].peak > 0.5 && Math.abs(audio[i].frequency - hz) <= 100, JSON.stringify(audio))
    assert.ok(Math.abs(audio[i].center - 1200) < 120, JSON.stringify(audio))
  }
  assert.ok(
    stats.drawn > 120 && stats.handoffs >= 5 && stats.underruns === 0 && stats.maxGap < 100,
    JSON.stringify(stats),
  )
  // Pausing while a replacement is still in flight must show the latest edit.
  await click('재생')
  await wait(final.frame + 4)
  await page.evaluate(() => {
    document.querySelector('[aria-label="V1 켜기/끄기"]').click()
    document.body.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyK', bubbles: true }))
  })
  await btn('재생').waitFor()
  await page.waitForFunction(() => {
    const c = document.querySelector('.stage canvas')
    return (
      c.dataset.frame && c.getContext('2d').getImageData(c.width * 0.4, c.height * 0.7, 1, 1).data[0] < 10
    )
  })
  await click('V1 켜기/끄기')
  await page.waitForFunction(() => {
    const c = document.querySelector('.stage canvas')
    return (
      c.dataset.frame && c.getContext('2d').getImageData(c.width * 0.4, c.height * 0.7, 1, 1).data[0] > 100
    )
  })
  await shot()
  return { offset, black, restored, b, final, audio, stats }
})
