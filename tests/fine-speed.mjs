import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'
await project(
  'fine-speed',
  async ({ page, click, input, render, total, jump, key, shot }) => {
    await total(10)
    const summary = page.locator('.retime summary')
    const reveal = async () => {
      if (!(await page.locator('.retime[open]').count())) await summary.click()
    }
    const length = page.getByLabel('속도 변경 후 프레임 수', { exact: true })
    const from = page.getByLabel('시작 속도', { exact: true })
    const reverse = page.getByLabel('역재생', { exact: true })
    await reveal()
    await input('시작 속도', 125.5)
    assert.equal(await length.inputValue(), '239')
    await click('속도 적용')
    await click('실행 취소')
    await reveal()
    assert.equal(await length.inputValue(), '300')
    await input('속도 변경 후 프레임 수', 197)
    assert.equal(await from.inputValue(), '152.2843')
    await reverse.check()
    await click('속도 적용')
    await jump(80)
    await shot()
    await page.locator('.saved[title="저장됨"]').waitFor()
    await page.reload()
    await page.locator('.V1 .clip').waitFor()
    await reveal()
    assert.equal(await length.inputValue(), '197')
    assert.ok(await reverse.isChecked())
    await jump(80)
    await key('Shift+f')
    assert.equal(
      await page.getByLabel('원본 탐색').inputValue(),
      String(Math.ceil((300 * (197 - 80)) / 197) - 1),
    )
    await key('Escape')
    const backward = await render('-reverse')
    assert.equal(backward.codes.length, 197)
    for (let f = 0; f < 197; f++)
      assert.equal(backward.codes[f], Math.ceil(((197 - f) * 300) / 197) - 1, '역재생 ' + f)
    await reveal()
    await reverse.uncheck()
    await page.getByLabel('속도 램프').check()
    await input('시작 속도', 70.25)
    await input('종료 속도', 112.5)
    await click('속도 적용')
    const forward = await render('-ramp')
    const frames = Math.round(60000 / (70.25 + 112.5))
    assert.equal(forward.codes.length, frames)
    for (let f = 0; f < frames; f++) {
      const u = f / frames
      const exact = (300 * u * (2 * 70.25 + (112.5 - 70.25) * u)) / (70.25 + 112.5)
      assert.equal(forward.codes[f], Math.floor(exact + 0.00003), '가속 ' + f)
    }
    return { reverse: backward.codes.length, ramp: frames }
  },
  ['A'],
)
