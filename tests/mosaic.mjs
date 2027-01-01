import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'
import { detail, movingTarget, sampleFrames } from './subject.mjs'

const file = movingTarget('mosaic')
const code = (v) => Math.round(v * 10) / 10
await project(
  'mosaic',
  async ({ page, jump, key, click, input, shot, render, total }) => {
    await total(4)
    const layers = page.locator('.grades summary')
    const picker = page.getByLabel('모자이크', { exact: true })
    await jump(60)
    await layers.click()
    await picker.selectOption('72')
    const direct = await render('-full')
    const entire = sampleFrames(direct.output)
    const maxFull = Math.max(...Array.from({ length: 120 }, (_, f) => detail(entire, f)))
    assert.ok(maxFull < 18, String(maxFull))
    await click('실행 취소')
    await jump(60)
    await key('Shift+l')
    const layer = page.locator('.V2 .clip[data-adjustment=true]')
    await layer.waitFor()
    if (!(await picker.isVisible())) await layers.click()
    await picker.selectOption('36')
    await input('모자이크 블록 크기', 54)
    await click('가운데 타원으로 제한')
    await jump(61)
    await shot()
    const image = () => page.locator('.stage>canvas').evaluate((c) => c.toDataURL())
    const masked = await image()
    await key('Shift+g')
    await jump(62)
    await jump(61)
    assert.equal((await image()) === masked, true, '색 보정을 꺼도 모자이크와 마스크는 유지된다')
    await key('Shift+g')
    await page.locator('.saved[title="저장됨"]').waitFor()
    await page.reload()
    await layer.waitFor()
    await layer.click()
    await jump(60)
    if (!(await picker.isVisible())) await layers.click()
    assert.equal(await page.getByLabel('모자이크 블록 크기').inputValue(), '54')
    const selective = await render('-region')
    const pixels = sampleFrames(selective.output)
    const original = sampleFrames(file)
    const ratios = Array.from({ length: 120 }, (_, f) => detail(pixels, f) / detail(original, f))
    const inside = Math.max(...ratios.slice(57, 76))
    const outside = Math.min(...ratios.slice(0, 20), ...ratios.slice(110))
    assert.ok(inside < 0.25 && outside > 0.66, JSON.stringify({ inside, outside, ratios }))
    await click('편집 명령')
    await page.getByPlaceholder('편집할 내용을 입력하세요').fill('모자이크 72')
    await click('변경 미리보기')
    await page
      .getByText(/모자이크 크기 72/)
      .first()
      .waitFor()
    return { frames: 120, maxFull: code(maxFull), inside: code(inside * 100), outside: code(outside * 100) }
  },
  [file],
)
