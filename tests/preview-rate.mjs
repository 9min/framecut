import { project } from './edit-kit.mjs'
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
const folder = '.loop/evidence/' + (process.env.RUN || 'local')
mkdirSync(folder, { recursive: true })
const file = folder + '/preview-sixty-source.mp4'
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-y',
  '-i',
  '.loop/media/A.mp4',
  '-vf',
  'scale=960:540:flags=neighbor,settb=1/60000,setpts=N*1000,fps=60',
  '-t',
  '5',
  '-r',
  '60',
  '-c:v',
  'libx264',
  '-threads',
  '4',
  '-crf',
  '15',
  '-preset',
  'veryfast',
  '-g',
  '60',
  '-c:a',
  'copy',
  file,
])
await project(
  'preview-rate',
  async ({ page, btn, click, key, jump, shot, total }) => {
    await total(5)
    await page.getByLabel('미리보기 해상도').selectOption('540')
    await jump(0)
    await click('재생 상태')
    const was = async (fps) =>
      assert.equal(await btn('미리보기 ' + fps + 'fps').getAttribute('aria-pressed'), 'true')
    await was(30)
    await click('미리보기 60fps')
    await was(60)
    await click('재생 상태 닫기')
    await page.evaluate(() => {
      const canvas = document.querySelector('.stage canvas')
      const ctx = canvas.getContext('2d')
      window.seq = []
      new MutationObserver(() => {
        const f = Number(canvas.dataset.frame)
        if (!Number.isFinite(f)) return
        const odd = Number(canvas.dataset.half || 0)
        const l = ctx.getImageData(
          0,
          Math.floor((canvas.height * 10) / 135),
          Math.ceil(0.6 * canvas.width),
          1,
        ).data
        let code = 0
        for (let i = 0; i < 10; i++)
          if (l[4 * Math.floor(((10 + 13.5 * i) * canvas.width) / 240) + 1] > 128) code += 1 << i
        window.seq.push({ f, odd, code })
      }).observe(canvas, { attributes: true, attributeFilter: ['data-frame', 'data-half'] })
    })
    const result = () =>
      page.evaluate(() => {
        const { rate, drawn, missed, maxGap, starved, underruns, cycles, handoffs } = window.__fcStats()
        const wrong = window.seq.filter((x) => !Number.isInteger(x.f) || x.f * 2 + x.odd !== x.code)
        return {
          rate,
          drawn,
          missed,
          maxGap,
          starved,
          underruns,
          cycles,
          handoffs,
          errors: wrong.slice(0, 3),
          odd: window.seq.filter((x) => x.odd).length,
        }
      })
    const clear = () => page.evaluate(() => (window.seq = []))
    const wait = () => page.waitForFunction(() => window.__fcStats().drawn >= 8)
    await click('재생')
    await wait()
    await btn('재생').waitFor({ timeout: 10000 })
    const whole = await result()
    console.log('60p', whole)
    assert.equal(whole.rate, 60)
    assert.equal(whole.drawn + whole.missed, 300)
    assert.equal(whole.underruns, 0)
    assert.ok(whole.odd > 125)
    assert.deepEqual(whole.errors, [])
    await click('재생 상태')
    assert.match(await page.locator('.playback-heading').innerText(), /60 fps/)
    await shot()
    await click('재생 상태 닫기')
    await jump(10)
    await key('i')
    await jump(21)
    await key('o')
    await click('반복 재생')
    await clear()
    await click('재생')
    await page.waitForFunction(() => window.__fcStats().cycles >= 4)
    const repeated = await result()
    await key('Shift+p')
    await btn('재생').waitFor()
    await page.locator('.stage canvas[data-frame]:not([data-half])').waitFor()
    assert.ok(repeated.odd > 25)
    assert.equal(repeated.underruns, 0)
    assert.deepEqual(repeated.errors, [])
    await click('재생 상태')
    await was(30)
    await click('재생 상태 닫기')
    await clear()
    await click('재생')
    await page.waitForFunction(() => window.__fcStats().rate === 30 && window.__fcStats().cycles >= 2)
    const legacy = await result()
    await click('일시 정지')
    assert.equal(legacy.odd, 0)
    assert.deepEqual(legacy.errors, [])
    await click('반복 재생')
    await key('Escape')
    await page.locator('.V1 .clip').first().click()
    await key('Shift+n')
    await click('중첩 만들기')
    await page.locator('.V1 .clip[data-sequence]').waitFor()
    await key('Shift+p')
    await jump(15)
    await key('i')
    await jump(16)
    await key('o')
    await jump(0)
    await clear()
    await click('재생')
    await page.waitForFunction(() => window.__fcStats().rate === 60 && window.__fcStats().drawn >= 8)
    await click('반복 재생')
    await page.waitForFunction(() => window.__fcStats().handoffs > 0 && window.__fcStats().cycles >= 3)
    await clear()
    await page.waitForFunction(() => window.__fcStats().cycles >= 18)
    const tiny = await result()
    const pair = await page.evaluate(() => Array.from(new Set(window.seq.map((s) => s.code))).sort())
    assert.deepEqual(pair, [30, 31])
    assert.deepEqual(tiny.errors, [])
    assert.equal(tiny.underruns, 0)
    await click('반복 재생')
    await page.waitForFunction(() => window.__fcStats().handoffs >= 2 && window.seq.at(-1).f > 22)
    const resumed = await result()
    await click('일시 정지')
    assert.deepEqual(resumed.errors, [])
    await page.locator('.stage canvas[data-frame]:not([data-half])').waitFor()
    return { whole, repeated, legacy, tiny, resumed, pair }
  },
  [file],
)
