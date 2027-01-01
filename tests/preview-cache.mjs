import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'
import { sixtySource, watchNumbers } from './sixty-fixture.mjs'

const file = sixtySource('preview-cache')
await project(
  'preview-cache',
  async ({ page, btn, key, jump, click, total, shot }) => {
    await total(5)
    const signal = btn('재생 상태')
    const ready = () => page.waitForSelector('[data-cache="ready"]', { timeout: 16000 })
    let downloads = 0
    page.on('download', () => downloads++)
    await page.getByLabel('미리보기 해상도').selectOption('540')
    await jump(42)
    await key('i')
    await jump(102)
    await key('o')
    await key('Shift+p')
    await watchNumbers(page)
    await page.evaluate(async () => {
      const url = performance
        .getEntriesByType('resource')
        .map((r) => r.name)
        .find((x) => new URL(x).pathname === '/src/media.ts')
      const { Bank } = await import(url)
      const open = Bank.prototype.video
      window.opens = []
      Bank.prototype.video = function (a) {
        window.opens.push(a.id === 'prerender' ? 'rendered' : 'source')
        return open.call(this, a)
      }
      const start = AudioBufferSourceNode.prototype.start
      window.heard = 0
      AudioBufferSourceNode.prototype.start = function (...args) {
        window.heard++
        return start.apply(this, args)
      }
    })
    await key('Alt+Enter')
    await ready()
    assert.equal(await page.locator('.rendered-band').getAttribute('data-state'), 'ready')
    await signal.click()
    assert.match(await page.locator('.range-preview').innerText(), /540p · 60 fps/)
    await shot()
    await click('재생 상태 닫기')
    const reset = () =>
      page.evaluate(() => {
        window.seq = []
        window.opens = []
        window.heard = 0
      })
    const result = () =>
      page.evaluate(() => {
        const { drawn, missed, starved, underruns, rate, cycles, maxGap } = window.__fcStats()
        const wrong = window.seq.filter((x) => x.f * 2 + x.odd !== x.code)
        return {
          drawn,
          missed,
          starved,
          underruns,
          rate,
          cycles,
          maxGap,
          wrong: wrong.slice(0, 3),
          odd: window.seq.filter((x) => x.odd).length,
          opens: window.opens,
          heard: window.heard,
        }
      })
    await jump(25)
    await reset()
    await click('재생')
    await page.waitForFunction(() => window.__fcStats().drawn > 5)
    await btn('재생').waitFor({ timeout: 12000 })
    const through = await result()
    console.log('through', through)
    assert.equal(through.rate, 60)
    assert.equal(through.drawn + through.missed, 250)
    assert.deepEqual(through.wrong, [])
    assert.deepEqual(through.opens.slice(0, 3), ['source', 'rendered', 'source'])
    assert.ok(through.odd > 80 && through.heard > 1)
    await click('반복 재생')
    await jump(42)
    await reset()
    await click('재생')
    await page.waitForFunction(() => window.__fcStats().cycles >= 1)
    const loop = await result()
    assert.deepEqual(loop.wrong, [])
    assert.ok(loop.opens.length >= 2 && loop.opens.every((x) => x === 'rendered'), JSON.stringify(loop))
    assert.ok(loop.heard > 0)
    await click('일시 정지')
    await click('반복 재생')
    await click('클립 음소거')
    assert.equal(await signal.getAttribute('data-cache'), 'ready')
    await key('Shift+g')
    assert.equal(await page.locator('.rendered-band').getAttribute('data-state'), 'off')
    await jump(44)
    await reset()
    await click('재생')
    await page.waitForFunction(() => window.__fcStats().drawn >= 6)
    await click('일시 정지')
    const bypass = await result()
    assert.ok(bypass.opens.includes('source') && !bypass.opens.includes('rendered'))
    await key('Shift+g')
    await click('V1 켜기/끄기')
    assert.equal(await signal.getAttribute('data-cache'), null)
    await click('V1 켜기/끄기')
    await key('Shift+p')
    await signal.click()
    await click('구간 미리 렌더')
    await ready()
    await click('미리 렌더 지우기')
    assert.equal(await signal.getAttribute('data-cache'), null)
    assert.equal(downloads, 0)
    return { through, loop, bypass: bypass.opens, downloads }
  },
  [file],
)
