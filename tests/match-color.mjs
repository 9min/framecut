import assert from 'node:assert/strict'
import { createCanvas } from '@napi-rs/canvas'
import { mkdirSync, writeFileSync } from 'node:fs'
import { project } from './edit-kit.mjs'
const out = '.loop/evidence/' + (process.env.RUN || 'local')
mkdirSync(out, { recursive: true })
const chart = (name, values) => {
  const c = createCanvas(480, 270),
    ctx = c.getContext('2d')
  for (const [i, value] of values.entries()) {
    ctx.fillStyle = value
    ctx.fillRect(i * 120, 0, 120, 270)
  }
  const path = out + '/' + name + '.png'
  writeFileSync(path, c.toBuffer('image/png'))
  return path
}
const files = [
  chart('gold', ['#846d62', '#a78c7e', '#be9f91', '#d4b3a2']),
  chart('slate', ['#5c666e', '#77838c', '#8896a0', '#98a8b2']),
]
await project(
  'match-color',
  async ({ page, click, btn, jump, shot, key }) => {
    const source = page.locator('.stage>canvas')
    const colors = (el) =>
      el.evaluate((c) => {
        const ctx = c.getContext('2d')
        return [1, 3, 5, 7].flatMap((x) =>
          [...ctx.getImageData((c.width * x) / 8, c.height / 2, 1, 1).data].slice(0, 3),
        )
      })
    const gap = (a, b) => Math.max(...a.map((x, i) => Math.abs(x - b[i])))
    await click('클립 gold.png')
    await jump(22)
    const target = await colors(source)
    await key('Shift+b')
    await btn('기준 화면에 색 맞추기').waitFor()
    await click('클립 slate.png')
    await jump(170)
    const before = await colors(source)
    await click('기준 화면에 색 맞추기')
    const preview = page.locator('canvas[aria-label="추천 보정"]')
    await preview.waitFor()
    const expected = await colors(preview)
    assert.ok(gap(target, expected) <= 9, JSON.stringify({ expected, target, before }))
    await click('적용 전 보기')
    assert.deepEqual(await colors(page.locator('canvas[aria-label="기존 보정"]')), before)
    await click('노출만')
    await preview.waitFor()
    const strength = page.getByLabel('색 맞춤 강도')
    await strength.fill('45')
    await preview.waitFor()
    const values = () => page.locator('.match-numbers strong').allTextContents()
    assert.deepEqual((await values()).slice(0, 2), ['0', '0'])
    await click('색만')
    await preview.waitFor()
    assert.equal((await values())[2], '0')
    await page.setViewportSize({ width: 390, height: 816 })
    assert.equal(await page.locator('dialog').evaluate((d) => d.scrollWidth > d.clientWidth + 1), false)
    await shot('-phone')
    await key('Escape')
    await page.setViewportSize({ width: 1440, height: 900 })
    assert.deepEqual(await colors(source), before)
    await click('기준 화면에 색 맞추기')
    await preview.waitFor()
    await shot()
    await click('색 맞춤 적용')
    await jump(171)
    const after = await colors(source)
    assert.ok(gap(expected, after) <= 2, JSON.stringify({ expected, after }))
    await click('실행 취소')
    await jump(172)
    assert.deepEqual(await colors(source), before)
    await key('Escape')
    await click('클립 slate.png')
    await jump(170)
    await click('편집 명령')
    await page.locator('textarea').first().fill('0초 기준 색 맞추기')
    await click('변경 미리보기')
    await page
      .getByText(/색 맞추기 · 기준/)
      .first()
      .waitFor()
    await click('한 번에 적용')
    await click('명령 닫기')
    await jump(173)
    assert.ok(gap(expected, await colors(source)) <= 2)
    return {
      before: gap(target, before),
      after: gap(target, after),
      preview: gap(expected, after),
      chat: true,
    }
  },
  files,
)

await project(
  'match-scene',
  async ({ page, click, jump, key, btn, shot }) => {
    await click('클립 15708456.mp4')
    await jump(93)
    await key('Shift+b')
    const compare = btn('기준 화면에 색 맞추기')
    await compare.waitFor()
    await compare.click()
    await page.getByText(/두 장면의 색이 이미 비슷/).waitFor()
    assert.equal(await btn('색 맞춤 적용').count(), 0)
    await key('Escape')
    await click('클립 15448879.mp4')
    await jump(349)
    await key('Shift+l')
    await page.locator('.clip[data-adjustment=true]').waitFor()
    await compare.click()
    const picture = page.locator('[aria-label="추천 보정"]')
    await picture.waitFor()
    await shot()
    const values = await page.locator('.match-numbers strong').allTextContents()
    const range = async (label) =>
      page.getByLabel(label, { exact: true }).evaluate((c) => {
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
        let high = 0,
          low = 0
        for (let i = 0; i < d.length; i += 4) {
          const v = Math.max(d[i], d[i + 1], d[i + 2])
          if (v >= 251) high++
          if (v <= 6) low++
        }
        return { high: (4 * high) / d.length, low: (4 * low) / d.length }
      })
    const graded = await range('추천 보정')
    await click('적용 전 보기')
    const raw = await range('기존 보정')
    await click('적용 전 보기')
    assert.ok(graded.high <= raw.high + 0.01 && graded.low <= raw.low + 0.01)
    assert.ok(+values[2] > 0)
    await page.getByText(/디테일을 보호/).waitFor()
    await click('색 맞춤 적용')
    await page.locator('.saved[title="저장됨"]').waitFor()
    await page.reload()
    await page.locator('.clip[data-adjustment=true]').click()
    await page.locator('.tone summary').click()
    for (const [i, name] of ['색온도', '색조', '노출'].entries())
      assert.equal(+(await page.getByLabel(name + ' 값', { exact: true }).inputValue()), +values[i])
    return { values, raw, graded }
  },
  ['public/demo/15708456.mp4', 'public/demo/15448879.mp4'],
)
