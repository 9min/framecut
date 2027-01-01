import { project } from './edit-kit.mjs'
import assert from 'node:assert/strict'

await project(
  'inspect-cache',
  async ({ page, click, input }) => {
    await page.evaluate(() => {
      const output = new WeakSet()
      const post = Worker.prototype.postMessage
      window.pictureCounts = { reads: 0, created: 0, closed: 0 }
      Worker.prototype.postMessage = function (data, ...args) {
        if (data?.files && data?.fps && data?.p && Number.isInteger(data.a)) {
          output.add(this)
          window.pictureCounts.created++
        }
        if (output.has(this) && typeof data === 'number') window.pictureCounts.reads++
        return post.call(this, data, ...args)
      }
      const close = ImageBitmap.prototype.close
      ImageBitmap.prototype.close = function () {
        if (this.width === 960 && this.height === 540) window.pictureCounts.closed++
        return close.call(this)
      }
    })
    await click('내보내기')
    await page.getByLabel('해상도', { exact: true }).selectOption('720')
    await click('출력 프레임 확인')
    const wait = (n) => page.locator('.check-canvas canvas[data-output="' + n + '"]').waitFor()
    await page.locator('.check-canvas canvas[data-output]').waitFor()
    await input('출력 프레임 번호', 31)
    await wait(31)
    const visit = async (ids) =>
      page.evaluate(async (ids) => {
        const canvas = document.querySelector('.check-canvas canvas')
        const step = (dir) => document.querySelector('button[aria-label="' + dir + ' 출력 프레임"]')
        const next = step('다음'),
          previous = step('이전')
        const counts = window.pictureCounts
        const before = counts.reads
        const delays = [],
          display = [],
          codes = []
        for (const index of ids) {
          const button = index > Number(canvas.dataset.output) ? next : previous
          const start = performance.now()
          await new Promise((resolve, reject) => {
            const timeout = setTimeout(() => {
              observer.disconnect()
              reject(Error('화면 대기 ' + index))
            }, 5000)
            const observer = new MutationObserver(() => {
              if (Number(canvas.dataset.output) !== index) return
              clearTimeout(timeout)
              observer.disconnect()
              resolve()
            })
            observer.observe(canvas, { attributes: true, attributeFilter: ['data-output'] })
            button.click()
          })
          delays.push(performance.now() - start)
          await new Promise((resolve) => requestAnimationFrame(() => resolve()))
          display.push(performance.now() - start)
          const data = canvas
            .getContext('2d')
            .getImageData(0, Math.floor((canvas.height * 10) / 135), canvas.width, 1).data
          let n = 0
          for (let j = 0; j < 10; j++)
            if (data[4 * Math.floor(((10 + 13.5 * j) * canvas.width) / 240) + 1] > 128) n |= 1 << j
          codes.push(n)
        }
        return { reads: counts.reads - before, delays, display, codes }
      }, ids)
    const prepare = await visit([32, 33, 34, 35, 36])
    assert.deepEqual(prepare.codes, [31, 32, 33, 34, 35])
    const ids = Array.from({ length: 3 }, () => [35, 34, 33, 32, 31, 32, 33, 34, 35, 36]).flat()
    const result = await visit(ids)
    assert.deepEqual(
      result.codes,
      ids.map((i) => i - 1),
    )
    if (process.env.FRAMECUT_RECHECK !== '1') assert.equal(result.reads, 0)
    const trim = await visit([37, 36, 35, 34, 33, 32, 31])
    assert.deepEqual(trim.codes, [36, 35, 34, 33, 32, 31, 30])
    if (process.env.FRAMECUT_RECHECK !== '1') assert.equal(trim.reads, 2)
    const before = await page.evaluate(() => ({ ...window.pictureCounts }))
    await page.getByLabel('출력 프레임 속도').selectOption('60')
    await wait(61)
    const after = await page.evaluate(() => ({ ...window.pictureCounts }))
    assert.equal(after.reads, before.reads + 1)
    assert.equal(after.created, before.created + 1)
    if (process.env.FRAMECUT_RECHECK !== '1') assert.equal(after.closed - before.closed, 6)
    await click('출력 프레임 확인')
    await page.locator('.check-canvas').waitFor({ state: 'hidden' })
    const final = await page.evaluate(() => ({ ...window.pictureCounts }))
    assert.ok(final.closed >= final.reads)
    const pct = (values, p) => values.toSorted((a, b) => a - b)[Math.ceil(p * values.length) - 1]
    return {
      reads: result.reads,
      p50: pct(result.delays, 0.5),
      p95: pct(result.delays, 0.95),
      display95: pct(result.display, 0.95),
      visits: ids.length,
      released: final.closed,
    }
  },
  ['A'],
)
