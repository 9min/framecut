import { project } from './edit-kit.mjs'
import assert from 'node:assert/strict'
import { createCanvas, loadImage } from '@napi-rs/canvas'

await project('reference', async ({ page, key, btn, click, total, jump, shot, render }) => {
  await total(20)
  await jump(15)
  const capture = page.locator('.reference-view')
  const handle = page.getByRole('slider', { name: '비교 분할선' })
  const canvas = page.locator('.stage>canvas')
  const color = () =>
    canvas.evaluate((c) =>
      Array.from(
        c.getContext('2d').getImageData(Math.floor(0.64 * c.width), Math.floor(0.62 * c.height), 1, 1).data,
      ).slice(0, 3),
    )
  const a = await color()
  await click('재생 상태')
  await click('현재 화면 고정하고 비교 · Shift+B')
  await handle.waitFor()
  await jump(345)
  const b = await color()
  assert.notDeepEqual(a, b)
  const check = async (samples) => {
    const fit = await page.locator('.reference-fit').boundingBox()
    // Inspect the composited browser screenshot, including both overlaid
    // canvases. Decode PNG directly so a blocked stdin pipe cannot stall CI.
    const image = await loadImage(await page.screenshot())
    const { width, height } = page.viewportSize()
    assert.equal(image.width, width)
    assert.equal(image.height, height)
    const ctx = createCanvas(width, height).getContext('2d')
    ctx.drawImage(image, 0, 0)
    for (const [x, y, expected] of samples) {
      const sample = ctx.getImageData(
        Math.floor(fit.x + x * fit.width),
        Math.floor(fit.y + y * fit.height),
        1,
        1,
      )
      const actual = [...sample.data.subarray(0, 3)]
      assert.ok(
        actual.every((v, i) => Math.abs(v - expected[i]) < 8),
        JSON.stringify({ x, y, expected, actual, fit }),
      )
    }
  }
  await check([
    [0.25, 0.62, a],
    [0.75, 0.62, b],
  ])
  const rect = await handle.boundingBox(),
    fit = await page.locator('.reference-fit').boundingBox()
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2)
  await page.mouse.down()
  await page.mouse.move(fit.x + fit.width * 0.35, fit.y + fit.height * 0.5, { steps: 8 })
  await page.mouse.up()
  assert.equal(await handle.getAttribute('aria-valuenow'), '35')
  await handle.press('Shift+ArrowRight')
  assert.equal(await handle.getAttribute('aria-valuenow'), '45')
  await click('기준과 현재 위치 교환')
  await check([
    [0.25, 0.62, b],
    [0.75, 0.62, a],
  ])
  await shot('-vertical')
  await click('상하 분할')
  await check([
    [0.64, 0.28, b],
    [0.64, 0.68, a],
  ])
  await handle.press('Home')
  assert.equal(await handle.getAttribute('aria-valuenow'), '0')
  await handle.dblclick()
  await page.locator('.reference-handle[aria-valuenow="50"]').waitFor()
  await click('나란히 보기')
  await check([
    [0.26, 0.55, b],
    [0.76, 0.55, a],
  ])
  await shot('-side')
  await click('기준 시각으로 이동')
  await page.locator('.stage>canvas[data-frame="15"]').waitFor()
  await jump(375)
  await click('현재 화면으로 기준 교체')
  await page.locator('.reference-time time').getByText('00:00:12:15').waitFor()
  await page.getByLabel('미리보기 해상도').selectOption('540')
  await page.waitForFunction(() => document.querySelector('.stage>canvas').height === 540)
  await jump(75)
  await check([
    [0.26, 0.55, a],
    [0.76, 0.55, b],
  ])
  await page.setViewportSize({ width: 390, height: 820 })
  await page.locator('.reference-tools').waitFor()
  assert.ok(
    await capture.evaluate((e) => {
      const a = e.getBoundingClientRect(),
        b = e.querySelector('.reference-tools').getBoundingClientRect()
      return b.left >= a.left && b.right <= a.right
    }),
  )
  await page.setViewportSize({ width: 1440, height: 900 })
  await key('Escape')
  await capture.waitFor({ state: 'detached' })
  await key('Shift+b')
  await capture.waitFor()
  const { codes } = await render()
  assert.deepEqual(
    codes,
    Array.from({ length: 600 }, (_, i) => (i >= 300 ? 512 + i - 300 : i)),
  )
  await key('Shift+b')
  await capture.waitFor({ state: 'detached' })
  await key('Shift+b')
  await capture.waitFor()
  await page.getByLabel('화면 비율').selectOption('9:16')
  await capture.waitFor({ state: 'detached' })
  await page.waitForSelector('.stage canvas[data-frame]')
  await key('Shift+b')
  await capture.waitFor()
  await page.reload()
  await page.waitForSelector('.stage canvas[data-frame]')
  assert.equal(await capture.count(), 0)
  await btn('재생').waitFor()
  return { a, b, frames: codes.length, modes: 3, swapped: true }
})
