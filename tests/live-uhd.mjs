import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'
import { tapPlayback } from './audio-tap.mjs'
import { uhdSources } from './uhd-fixture.mjs'

await project(
  'live-uhd',
  async ({ page, key, click, btn, shot }) => {
    page.setDefaultTimeout(18000)
    await page.waitForSelector('.saved[title="저장됨"]')
    const sources = await page.evaluate(async () => {
      const { restore, save } = await import('/src/store.ts')
      const { clip } = await import('/src/model.ts')
      const { project: p, revision } = await restore()
      const [a, b] = p.assets
      p.clips = [
        { ...clip(a, 0), gain: -6 },
        { ...clip(b, 0, 'V2'), gain: -6, scale: 40, x: 25, y: 25 },
      ]
      await save({ project: p, revision: revision + 1, selection: p.clips[0].id, head: 0 }, {})
      return p.assets.map((a) => [a.width, a.height, a.frames])
    })
    assert.deepEqual(sources, [
      [3840, 2160, 240],
      [3840, 2160, 240],
    ])
    await page.reload()
    await page.locator('.stage canvas[data-frame="0"]').waitFor()
    await page.selectOption('[aria-label="미리보기 해상도"]', '1080')
    await click('재생 상태')
    await click('프록시 관리 · 0 / 2 준비됨')
    await click('2개 프록시 만들기')
    await page.getByText('준비됨 2 / 2').waitFor({ timeout: 45000 })
    await click('편집기로 돌아가기')
    await btn('프록시 사용 중').waitFor()
    await page.waitForSelector('.stage canvas[width="1920"][data-frame="0"]')
    await page.evaluate(() => {
      const prepare = VideoDecoder.prototype.configure
      window.widths = []
      VideoDecoder.prototype.configure = function (config) {
        window.widths.push(config.codedWidth)
        return prepare.call(this, config)
      }
    })
    await tapPlayback(page)
    const wait = (f) =>
      page.waitForFunction((n) => Number(document.querySelector('.stage canvas').dataset.frame) >= n, f)
    const read = async () =>
      page.evaluate(() => {
        const c = document.querySelector('.stage canvas'),
          ctx = c.getContext('2d')
        const bits = (offset, scale) => {
          const row = ctx.getImageData(
            0,
            Math.round(c.height * (offset + (scale * 10) / 135)),
            c.width,
            1,
          ).data
          let code = 0
          for (let j = 0; j < 10; j++)
            if (row[4 * Math.round(c.width * (offset + (scale * (10 + 13.5 * j)) / 240)) + 1] > 128)
              code |= 1 << j
          return code
        }
        return [Number(c.dataset.frame), bits(0, 1), bits(0.55, 0.4)]
      })
    const samples = []
    await click('재생')
    await wait(14)
    samples.push(await read())
    await wait(24)
    await click('V2 켜기/끄기')
    await wait(43)
    samples.push(await read())
    await wait(54)
    await click('V2 켜기/끄기')
    await wait(74)
    samples.push(await read())
    await wait(85)
    await key('Shift+s')
    await page.waitForFunction(() => document.querySelectorAll('.V2 .clip').length === 2)
    await wait(101)
    await key('Control+z')
    await page.waitForFunction(() => document.querySelectorAll('.V2 .clip').length === 1)
    await wait(114)
    await click('V1 켜기/끄기')
    await wait(134)
    samples.push(await read())
    await wait(144)
    await click('V1 켜기/끄기')
    await wait(165)
    samples.push(await read())
    await wait(201)
    await click('일시 정지')
    const { stats, signals } = await page.evaluate(() => {
      const { frames: _frames, seekMs: _seekMs, ...stats } = window.__fcStats()
      const signals = Array.from({ length: 7 }, (_, i) => {
        const start = window.originSample + i * 48000 + 24000
        const d = window.timelinePcm.subarray(start, start + 2400)
        function tone(hz) {
          let x = 0,
            y = 0
          for (const [i, v] of d.entries()) {
            const angle = (i * 2 * Math.PI * hz) / 48000
            x += v * Math.cos(angle)
            y += v * Math.sin(angle)
          }
          return +((2 * Math.hypot(x, y)) / 2400).toFixed(4)
        }
        const sum = d.reduce((a, x) => a + x * x, 0)
        const center = d.reduce((a, x, i) => a + i * x * x, 0) / sum
        return { at: i + 0.525, a: tone(700), b: tone(1100), errorMs: +((center - 1200) / 48).toFixed(4) }
      })
      return { stats, signals }
    })
    await shot()
    const widths = await page.evaluate(() => window.widths)
    assert.ok(widths.length >= 2 && widths.every((w) => w === 960), JSON.stringify(widths))
    await click('재생 상태')
    await btn('프록시 관리 · 2 / 2 준비됨').waitFor()
    for (const [i, [f, a, b]] of samples.entries()) {
      assert.equal(a, i === 3 ? 0 : f)
      if (i === 1) assert.ok(b < 512)
      else assert.equal(b, 512 + f)
    }
    for (const [i, s] of signals.entries()) {
      assert.ok(i === 4 ? s.a < 0.01 : s.a > 0.1)
      assert.ok(i === 1 ? s.b < 0.01 : s.b > 0.1)
      assert.ok(Math.abs(s.errorMs) < 2)
    }
    assert.ok(stats.drawn >= 190 && stats.handoffs >= 4 && stats.underruns === 0 && stats.resolution === 1080)
    return { sources, samples, signals, stats, widths }
  },
  uhdSources(),
)
