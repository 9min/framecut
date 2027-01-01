import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'
await project('shuttle', async ({ page, btn, key, jump, shot, click }) => {
  await jump(330)
  await page.evaluate(() => {
    const c = document.querySelector('.stage canvas')
    const start = AudioBufferSourceNode.prototype.start
    window.started = 0
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.started++
      return start.apply(this, args)
    }
    window.review = []
    new MutationObserver(() => {
      if (c.dataset.frame) window.review.push([Number(c.dataset.frame), performance.now()])
    }).observe(c, { attributes: true, attributeFilter: ['data-frame'] })
  })
  const frame = () => page.locator('.stage canvas').evaluate((c) => Number(c.dataset.frame))
  const log = () => page.evaluate(() => window.review)
  const reset = () =>
    page.evaluate(() => {
      window.review = []
    })
  const wait = async (n) => page.waitForFunction((n) => window.review.length >= n, n)
  const expect = async (speed) => {
    const badge = btn('셔틀 재생 정지')
    await badge.waitFor()
    assert.equal(
      (await badge.textContent()).trim(),
      (speed > 0 ? '▶▶ 정방향 ' : '◀◀ 역방향 ') + Math.abs(speed) + '× · 음소거',
    )
    await reset()
    await wait(12)
    const seq = await log()
    assert.ok(
      seq.slice(1).every(([f], i) => f === seq[i][0] + speed),
      JSON.stringify(seq),
    )
    return seq
  }
  const stop = async () => {
    await key('k')
    await btn('재생').waitFor()
    const at = await frame()
    await page.waitForTimeout(150)
    assert.equal(await frame(), at)
    // Read the burned-in frame number in the two source files.
    const code = await page.locator('.stage canvas').evaluate((c) => {
      const row = c.getContext('2d').getImageData(0, Math.floor((c.height * 10) / 135), c.width, 1).data
      let n = 0
      for (let i = 0; i < 10; i++)
        if (row[Math.floor(((10 + i * 13.5) * c.width) / 240) * 4] > 127) n += 2 ** i
      return n
    })
    assert.equal(code, at >= 300 ? 512 + at - 300 : at)
    return at
  }
  await key('j')
  const reverse = await expect(-1)
  await page.waitForFunction(() => Number(document.querySelector('.stage canvas').dataset.frame) < 296)
  await key('j')
  const twice = await expect(-2)
  await shot('-reverse')
  await key('j')
  const four = await expect(-4)
  const paused = await stop()
  assert.equal(await page.evaluate(() => window.started), 0)
  await key('Alt+j')
  await page.waitForFunction(
    (n) => Number(document.querySelector('.stage canvas').dataset.frame) === n,
    paused - 30,
  )
  await key('Alt+l')
  await page.waitForFunction(
    (n) => Number(document.querySelector('.stage canvas').dataset.frame) === n,
    paused,
  )
  await key('l')
  await page.waitForFunction(() => window.started > 0)
  await key('l')
  const forward = await expect(2)
  await key('l')
  const fast = await expect(4)
  await stop()
  await jump(71)
  await key('i')
  await jump(90)
  await key('o')
  await click('반복 재생')
  await jump(78)
  await reset()
  await key('j')
  await wait(43)
  const loop = await log()
  assert.ok(loop.every(([n]) => n >= 71 && n < 90))
  assert.ok(
    loop.slice(1).every(([n], i) => n === 71 + ((loop[i][0] - 71 + 18) % 19)),
    JSON.stringify(loop),
  )
  await click('셔틀 재생 정지')
  await btn('재생').waitFor()
  await click('반복 재생')
  await jump(9)
  await key('j')
  await page.waitForFunction(() => document.querySelector('.stage canvas').dataset.frame === '0')
  await btn('재생').waitFor()
  await jump(411)
  await key('j')
  await key('l')
  await key('k')
  await btn('재생').waitFor()
  const frozen = await frame()
  await page.waitForTimeout(150)
  assert.equal(await frame(), frozen)
  await jump(220)
  await reset()
  await key('j')
  await wait(3)
  await key('End')
  await page.waitForFunction(() => document.querySelector('.stage canvas').dataset.frame === '599')
  await btn('재생').waitFor()
  await page.waitForTimeout(120)
  assert.equal(await frame(), 599)
  const summary = [reverse, twice, four, forward, fast].map((seq) => {
    const n = seq.length - 1
    return { step: seq[1][0] - seq[0][0], fps: +((1000 * n) / (seq[n][1] - seq[0][1])).toFixed(2) }
  })
  return { summary, paused, loop: loop.length, frozen }
})
