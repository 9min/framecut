import { project } from './edit-kit.mjs'
import { tapPlayback } from './audio-tap.mjs'
import assert from 'node:assert/strict'
await project(
  'live-fader',
  async ({ page, click, btn, jump, key, shot }) => {
    await jump(0)
    await tapPlayback(page)
    const open = () => click('오디오 트랙 믹서')
    await open()
    const slider = page.getByLabel('V1 게인', { exact: true })
    const gain = async () => Number(await slider.inputValue())
    const wait = (frame) =>
      page.waitForFunction((f) => +document.querySelector('.stage canvas').dataset.frame >= f, frame)
    const box = await slider.boundingBox()
    async function drag(percent) {
      const point = (v) => page.mouse.move(box.x + box.width * v, box.y + box.height / 2, { steps: 4 })
      await point(0.82)
      await page.mouse.down()
      await point(percent)
    }
    await click('믹서 재생')
    await wait(22)
    await drag(0.63)
    const canceled = await gain()
    assert.ok(canceled < -6)
    await wait(54)
    await key('Escape')
    await page.mouse.up()
    assert.equal(await gain(), 0)
    await wait(83)
    await drag(0.72)
    const applied = await gain()
    await wait(113)
    await page.mouse.up()
    await wait(144)
    const stats = await page.evaluate(() => {
      const { audioHandoffs, underruns, missed, maxGap } = window.__fcStats()
      const peaks = [15, 45, 75, 105, 135].map((f) => {
        const start = window.originSample + 1600 * f
        return Math.max(...window.timelinePcm.slice(start, start + 2400).map(Math.abs))
      })
      return { audioHandoffs, underruns, missed, maxGap, peaks }
    })
    await click('믹서 정지')
    assert.equal(await gain(), applied)
    assert.equal(await btn('믹서 재생').count(), 1)
    await shot()
    const expected = [0, canceled, 0, applied, applied]
    for (const [i, db] of expected.entries()) {
      const level = stats.peaks[0] * 10 ** (db / 20)
      assert.ok(Math.abs(stats.peaks[i] - level) < 0.004, JSON.stringify({ stats, expected }))
    }
    assert.ok(stats.audioHandoffs >= 3 && stats.underruns === 0)
    await click('닫기')
    await click('실행 취소')
    await open()
    assert.equal(await gain(), 0)
    await click('닫기')
    await click('다시 실행')
    await open()
    assert.equal(await gain(), applied)
    await click('닫기')
    await page.locator('.saved[title="저장됨"]').waitFor()
    await page.reload()
    await open()
    assert.equal(await gain(), applied)
    return { ...stats, canceled, applied }
  },
  ['A'],
)
