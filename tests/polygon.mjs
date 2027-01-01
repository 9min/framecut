import { project } from './edit-kit.mjs'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'

await project(
  'polygon',
  async ({ page, click, btn, input, shot, jump, key, render }) => {
    await click('클립 A.mp4')
    await input('길이 초', 2)
    await jump(12)
    await key('Shift+l')
    await page.locator('.V2 .clip[data-adjustment=true]').waitFor()
    await click('흑백')
    const open = async () => {
      if (!(await btn('다각형 마스크 편집').isVisible())) await page.locator('.grades summary').click()
      await click('다각형 마스크 편집')
      await page.locator('.poly-stage[data-display="edit"] canvas[data-frame]').waitFor()
    }
    await open()
    const svg = page.locator('.poly-stage svg')
    const pt = (x, y) =>
      svg.evaluate(
        (el, [x, y]) => {
          const r = el.getBoundingClientRect()
          return [r.x + x * r.width, r.y + y * r.height]
        },
        [x, y],
      )
    const dot = async (x, y) => page.mouse.click(...(await pt(x, y)))
    const count = async () => svg.locator('[data-point]').count()
    await dot(0.15, 0.2)
    await dot(0.8, 0.2)
    assert.equal(await btn('마스크 적용').isDisabled(), true)
    await dot(0.6, 0.88)
    await dot(0.25, 0.88)
    await dot(0.15, 0.2)
    assert.equal(await count(), 4)
    await dot(0.46, 0.2)
    assert.equal(await count(), 5)
    await key('ArrowDown')
    await key('Delete')
    assert.equal(await count(), 4)
    await click('점 편집 취소')
    assert.equal(await count(), 5)
    await click('점 편집 다시 실행')
    await input('다각형 페더', 18)
    await shot()
    await click('결과 보기')
    await page.locator('.poly-stage[data-display="result"]').waitFor()
    const scan = async (selector) =>
      page.locator(selector).evaluate((c) => {
        const ctx = c.getContext('2d')
        return [0.1, 0.42, 0.8].map((x) => {
          const [r, g] = ctx.getImageData(Math.round(x * c.width), Math.round(0.7 * c.height), 1, 1).data
          return g - r
        })
      })
    const match = (v) => v[0] > 72 && Math.abs(v[1]) < 7 && v[2] > 72
    const preview = await scan('.poly-stage canvas')
    assert.ok(match(preview), JSON.stringify(preview))
    await click('마스크 적용')
    await jump(14)
    const applied = await scan('.stage canvas')
    assert.ok(match(applied), JSON.stringify(applied))
    await click('실행 취소')
    await jump(13)
    assert.ok((await scan('.stage canvas')).every((n) => Math.abs(n) < 7))
    await click('다시 실행')
    await page.locator('.saved[title="저장됨"]').waitFor()
    await page.reload()
    await page.locator('.V2 .clip').click()
    await open()
    assert.equal(await count(), 4)
    await page.setViewportSize({ width: 390, height: 720 })
    await shot('-narrow')
    assert.ok(await page.locator('.poly-edit').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await click('취소')
    await page.setViewportSize({ width: 1440, height: 900 })
    const { output } = await render()
    const decoded = execFileSync(
      'ffmpeg',
      ['-v', 'error', '-i', output, '-vf', 'scale=480:270:flags=area,format=rgb24', '-f', 'rawvideo', '-'],
      { maxBuffer: 32e6 },
    )
    assert.equal(decoded.length, 60 * 480 * 270 * 3)
    for (let f = 0; f < 60; f++) {
      const v = [48, 202, 384].map((x) => {
        const i = ((f * 270 + 189) * 480 + x) * 3
        return decoded[i + 1] - decoded[i]
      })
      assert.ok(match(v), JSON.stringify({ f, v }))
    }
    await page.locator('.V2 .clip').click()
    await key('Delete')
    await click('클립 A.mp4')
    await jump(29)
    await open()
    await dot(0.12, 0.15)
    await dot(0.8, 0.14)
    await dot(0.5, 0.93)
    await key('Enter')
    await page.locator('.poly-options input[type=checkbox]').check()
    await click('마스크 적용')
    await jump(16)
    const inverted = await scan('.stage canvas')
    assert.ok(match(inverted), JSON.stringify(inverted))
    await open()
    await page.mouse.move(...(await pt(0.5, 0.93)))
    await page.mouse.down()
    await page.mouse.move(...(await pt(0.55, 0.78)))
    await page.mouse.up()
    await click('점 편집 취소')
    await click('점 편집 다시 실행')
    const y = Number(await page.getByLabel('꼭짓점 Y').inputValue())
    assert.ok(y > 77 && y < 79)
    await click('취소')
    return { preview, applied, inverted, frames: 60, restored: true }
  },
  ['A'],
)
