import assert from 'node:assert/strict'
import { createCanvas } from '@napi-rs/canvas'
import { mkdirSync, writeFileSync } from 'node:fs'
import { project } from './edit-kit.mjs'
const folder = '.loop/evidence/' + (process.env.RUN || 'local')
mkdirSync(folder, { recursive: true })
const file = folder + '/neutral-chart.png'
const canvas = createCanvas(640, 360)
const ctx = canvas.getContext('2d')
for (const [i, value] of ['#ffffff', '#9f8c6f', '#5c6e8c', '#000000'].entries()) {
  ctx.fillStyle = value
  ctx.fillRect(i * 160, 0, 160, 360)
}
writeFileSync(file, canvas.toBuffer('image/png'))
await project(
  'balance',
  async ({ page, click, btn, key, jump, total, shot, input }) => {
    await total(5)
    const view = page.locator('.stage>canvas')
    const pixel = (selector, x) =>
      selector.evaluate(
        (c, x) => [...c.getContext('2d').getImageData(x * c.width, c.height * 0.5, 1, 1).data].slice(0, 3),
        x,
      )
    const gray = (c) => Math.max(...c) - Math.min(...c) <= 2 && Math.min(...c) > 80
    const tone = page.locator('.tone summary')
    const picker = btn('중성색 표본 선택')
    const pick = async (x) => {
      await page.locator('.balance-pick:enabled').waitFor()
      const box = await picker.boundingBox()
      await picker.click({ position: { x: box.width * x, y: box.height * 0.5 } })
    }
    const apply = btn('색 맞추기')
    await jump(30)
    const raw = await pixel(view, 0.375)
    assert.deepEqual(raw, [159, 140, 111])
    await tone.click()
    await input('색온도 값', 24)
    await input('색조 값', 6)
    await input('노출 값', 0.2)
    await click('화이트 밸런스')
    await pick(0.1)
    await page
      .getByRole('alert')
      .filter({ hasText: /색 정보/ })
      .waitFor()
    assert.equal(await apply.isEnabled(), false)
    await pick(0.9)
    assert.equal(await apply.isEnabled(), false)
    await pick(0.375)
    const chart = page.locator('.balance-pick canvas')
    assert.deepEqual(await pixel(chart, 0.375), raw)
    await picker.press('ArrowRight')
    await page.getByLabel('표본 크기', { exact: true }).press('ArrowRight')
    assert.equal(await page.getByLabel('표본 크기', { exact: true }).inputValue(), '4')
    assert.equal(await apply.isEnabled(), true)
    await click('맞춘 색 미리보기')
    const corrected = await pixel(chart, 0.375)
    assert.ok(gray(corrected), JSON.stringify(corrected))
    await shot()
    await click('보정 전 보기')
    assert.deepEqual(await pixel(chart, 0.375), raw)
    await apply.click()
    await jump(31)
    const applied = await pixel(view, 0.375)
    assert.ok(gray(applied) && applied[0] > corrected[0] + 3, JSON.stringify(applied))
    const value = (field) => page.getByLabel(field + ' 값', { exact: true }).inputValue()
    assert.equal(await value('노출'), '0.2')
    assert.equal(await value('색온도'), '-56')
    assert.equal(await value('색조'), '16')
    await click('실행 취소')
    assert.equal(await value('색온도'), '24')
    assert.equal(await value('색조'), '6')
    await click('색온도와 노출 초기화')
    await jump(0)
    await key('Shift+l')
    await page.locator('.clip[data-adjustment=true]').waitFor()
    await jump(32)
    await tone.click()
    await click('화이트 밸런스')
    await pick(0.625)
    await apply.click()
    await jump(33)
    const layer = await pixel(view, 0.625)
    assert.ok(gray(layer))
    await click('실행 취소')
    await click('편집 명령')
    await page.getByLabel('편집 지시').fill('화이트 밸런스 62.5%, 50%')
    await click('변경 미리보기')
    await page
      .getByText(/색온도 → 65/)
      .first()
      .waitFor()
    await click('한 번에 적용')
    await click('명령 닫기')
    await jump(34)
    assert.deepEqual(await pixel(view, 0.625), layer)
    await tone.click()
    await click('화이트 밸런스')
    await page.setViewportSize({ width: 390, height: 780 })
    await pick(0.375)
    assert.equal(await page.locator('dialog').evaluate((d) => d.scrollWidth > d.clientWidth + 1), false)
    await shot('-phone')
    await key('Escape')
    await page.setViewportSize({ width: 1440, height: 900 })
    await jump(35)
    assert.deepEqual(await pixel(view, 0.625), layer)
    return { raw, corrected, applied, layer, undo: true, chat: true }
  },
  [file],
)
