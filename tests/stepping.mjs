import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { dualTimeline } from './dual.mjs'
const dir = '.loop/evidence/' + (process.env.RUN || 'local')
mkdirSync(dir, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(9000)
try {
  await dualTimeline(page)
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const jump = async (f) => {
    await click('재생 위치')
    const input = page.getByLabel('재생 위치', { exact: true })
    await input.fill(String(f / 30))
    await input.press('Enter')
    await page.locator('.stage canvas[data-frame="' + f + '"]').waitFor()
  }
  await jump(126)
  const results = await page.evaluate(async () => {
    const { VideoSampleSink } = await import('/src/codecs.ts')
    let reads = 0
    const proto = VideoSampleSink.prototype
    for (const name of ['getSample', 'samplesAtTimestamps']) {
      const original = proto[name]
      proto[name] = function (...args) {
        reads++
        return original.apply(this, args)
      }
    }
    const canvas = document.querySelector('.stage canvas')
    const seek = async (code, f) => {
      const tick = () => new Promise((r) => requestAnimationFrame(() => r(performance.now())))
      await tick()
      const start = performance.now()
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code, key: code }),
      )
      let end = await tick()
      while (Number(canvas.dataset.frame) !== f) {
        if (end - start > 2300) throw Error('expected ' + f + ', got ' + canvas.dataset.frame)
        end = await tick()
      }
      return { f, draw: window.__fcStats().seekMs.at(-1), input: end - start }
    }
    const forward = [],
      backward = []
    for (let f = 127; f <= 174; f++) forward.push(await seek('ArrowRight', f))
    const rightReads = reads
    for (let f = 173; f >= 126; f--) backward.push(await seek('ArrowLeft', f))
    const leftReads = reads - rightReads
    // Read pixels in a second pass so forced GPU readback doesn't affect latency.
    const verify = (f) => {
      const ctx = canvas.getContext('2d')
      const read = (origin, scale) => {
        const row = ctx.getImageData(
          0,
          Math.floor(canvas.height * (origin + (scale * 10) / 135)),
          canvas.width,
          1,
        ).data
        let id = 0
        for (let i = 0; i < 10; i++)
          if (row[Math.floor(canvas.width * (origin + (scale * (10 + i * 13.5)) / 240)) * 4] > 127)
            id += 2 ** i
        return id
      }
      const a = read(0, 1),
        b = read(0.6, 0.3)
      if (a !== (f < 150 ? 512 + f : f - 150 + 7) || b !== (f < 150 ? f : 512 + f - 150 + 11))
        throw Error('wrong pictures at ' + f + ': ' + a + ' / ' + b)
    }
    for (const code of ['ArrowRight', 'ArrowLeft']) {
      for (let k = 1; k <= 32; k++) {
        const f = code === 'ArrowRight' ? 126 + k : 158 - k
        await seek(code, f)
        verify(f)
      }
    }
    const q = (rows, key, p) =>
      rows.map((x) => x[key]).toSorted((a, b) => a - b)[Math.ceil(rows.length * p) - 1]
    const all = forward.concat(backward)
    return {
      reads: rightReads + leftReads,
      rightReads,
      leftReads,
      p50: q(all, 'draw', 0.5),
      p95: q(all, 'draw', 0.95),
      input95: q(all, 'input', 0.95),
      right50: q(forward, 'draw', 0.5),
      left50: q(backward, 'draw', 0.5),
      forward,
      backward,
      verified: 64,
    }
  })
  if (!process.env.FRAMECUT_RECHECK) {
    assert.ok(results.rightReads <= 10 && results.leftReads <= 32, JSON.stringify(results))
    const at = (f) => page.locator('.stage canvas[data-frame="' + f + '"]').waitFor()
    await click('다음 프레임')
    await at(127)
    await click('이전 프레임')
    await at(126)
    await page.keyboard.press('Shift+ArrowRight')
    await at(136)
    await page.evaluate(() => {
      for (let n = 0; n < 29; n++)
        document.body.dispatchEvent(
          new KeyboardEvent('keydown', {
            bubbles: true,
            cancelable: true,
            key: 'ArrowRight',
            code: 'ArrowRight',
            repeat: n > 0,
          }),
        )
    })
    await at(165)
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('Home')
    await at(0)
    await page.waitForTimeout(650)
    assert.equal(await page.locator('.stage canvas').getAttribute('data-frame'), '0')
  }
  assert.deepEqual(errors, [])
  writeFileSync(dir + '/stepping.json', JSON.stringify(results, null, 2))
  console.log('PASS stepping', { ...results, forward: undefined, backward: undefined })
} finally {
  await browser.close()
}
