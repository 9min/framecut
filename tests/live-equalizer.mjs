import { project } from './edit-kit.mjs'
import { tapPlayback } from './audio-tap.mjs'
import assert from 'node:assert/strict'
await project(
  'live-equalizer',
  async ({ page, click, btn, input, jump, key, shot }) => {
    await jump(0)
    await tapPlayback(page)
    const open = async () => {
      if (!(await page.locator('.eq-tool[open]').count())) await page.locator('.eq-tool summary').click()
      await page.locator('.eq-fields').waitFor()
      await page.locator('.eq-tool').evaluate((el) => el.scrollIntoView({ block: 'center' }))
    }
    await open()
    await input('중심 주파수 값', 700)
    await open()
    const slider = page.getByLabel('중음', { exact: true })
    const gain = async () => Number(await slider.inputValue())
    const wait = (frame) =>
      page.waitForFunction((f) => +document.querySelector('.stage canvas').dataset.frame >= f, frame)
    const box = await slider.boundingBox()
    await page.locator('.saved[title="저장됨"]').waitFor()
    const revision = () =>
      page.evaluate(async () => (await (await import('/src/store.ts')).restore()).revision)
    const before = await revision()
    async function drag(percent) {
      const point = (v) => page.mouse.move(box.x + box.width * v, box.y + box.height / 2, { steps: 4 })
      await point(0.5)
      await page.mouse.down()
      await point(percent)
    }
    await page.evaluate(() => {
      const configure = VideoDecoder.prototype.configure
      window.opens = 0
      VideoDecoder.prototype.configure = function (settings) {
        window.opens++
        return configure.call(this, settings)
      }
    })
    await click('재생')
    await wait(22)
    await drag(0.12)
    const canceled = await gain()
    assert.ok(canceled < -6)
    await wait(54)
    assert.equal(await revision(), before)
    await key('Escape')
    await page.mouse.up()
    assert.equal(await gain(), 0)
    await wait(83)
    await drag(0.28)
    const applied = await gain()
    assert.ok(applied < -3)
    await wait(113)
    assert.equal(await revision(), before)
    await page.mouse.up()
    await wait(144)
    await click('원음 비교')
    await wait(174)
    await click('원음 비교')
    await wait(207)
    const stats = await page.evaluate(() => {
      const { audioHandoffs, underruns, missed, maxGap } = window.__fcStats()
      const peaks = [15, 45, 75, 105, 135, 165, 195].map((f) => {
        const start = window.originSample + 1600 * f
        return Math.max(...window.timelinePcm.slice(start, start + 2400).map(Math.abs))
      })
      return { audioHandoffs, underruns, missed, maxGap, peaks, opens: window.opens }
    })
    await click('일시 정지')
    assert.equal(await gain(), applied)
    assert.equal(await btn('재생').count(), 1)
    await shot()
    const expected = [0, canceled, 0, applied, applied, 0, applied]
    for (const [i, db] of expected.entries()) {
      const level = stats.peaks[0] * 10 ** (db / 20)
      assert.ok(Math.abs(stats.peaks[i] - level) < 0.01, JSON.stringify({ stats, expected }))
    }
    assert.equal(stats.opens, 1)
    assert.ok(stats.audioHandoffs >= 3 && stats.underruns === 0)
    await page.locator('.saved[title="저장됨"]').waitFor()
    assert.equal(await revision(), before + 3)
    const graph = await page.locator('.eq-fields>svg').boundingBox()
    await page.mouse.move(graph.x + graph.width / 2, graph.y + 25)
    await page.mouse.down()
    await key('Escape')
    await page.mouse.move(graph.x + graph.width / 3, graph.y + 48)
    await page.mouse.up()
    assert.equal(await gain(), applied)
    assert.equal(await revision(), before + 3)
    await click('실행 취소')
    await click('실행 취소')
    await click('실행 취소')
    await open()
    assert.equal(await gain(), 0)
    await click('다시 실행')
    await open()
    assert.equal(await gain(), applied)
    await page.locator('.saved[title="저장됨"]').waitFor()
    await page.reload()
    await open()
    assert.equal(await gain(), applied)
    return { ...stats, canceled, applied }
  },
  ['A'],
)
