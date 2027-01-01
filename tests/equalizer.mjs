import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'
import { inspect, file, dir } from './stereo-fixture.mjs'
await project(
  'equalizer',
  async ({ page, click, btn, input, shot, render }) => {
    const preset = page.getByLabel('이퀄라이저 프리셋')
    const value = (key) => page.getByLabel(key + ' 값', { exact: true })
    const open = async () => {
      const row = page.locator('.eq-tool summary')
      if (!(await page.locator('.eq-tool[open]').count())) await row.click()
      await preset.waitFor()
      await page.locator('.eq-tool').evaluate((el) => el.scrollIntoView({ block: 'center' }))
    }
    const wave = async (name) => {
      await click('내보내기')
      await click('WAV 오디오')
      const dl = page.waitForEvent('download', { timeout: 20000 })
      await click('WAV로 저장')
      const dest = dir + '/' + name + '.wav'
      await (await dl).saveAs(dest)
      await page.locator('dialog').waitFor({ state: 'hidden' })
      return inspect(dest)
    }
    await open()
    await preset.selectOption('speech')
    assert.equal(await value('중심 주파수').inputValue(), '2600')
    assert.equal(await value('중음').inputValue(), '3')
    await shot('-speech')
    const graph = page.locator('.eq-fields>svg')
    const b = await graph.boundingBox()
    await page.mouse.move(b.x + b.width * 0.7, b.y + b.height * 0.45)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width * 0.6, b.y + b.height * 0.32, { steps: 8 })
    await page.mouse.up()
    assert.ok(+(await value('중음').inputValue()) >= 5)
    await click('실행 취소')
    assert.equal(await preset.inputValue(), 'speech')
    await click('원음 비교')
    assert.equal(await btn('원음 비교').getAttribute('aria-pressed'), 'true')
    const clean = await wave('eq-clean')
    await click('원음 비교')
    await input('중심 주파수 값', 440)
    await input('폭 Q 값', 4)
    await input('중음 값', 9)
    await page.locator('.saved[title="저장됨"]').waitFor()
    await page.reload()
    await page.locator('.V1 .clip').click()
    await open()
    assert.equal(await value('중음').inputValue(), '9')
    assert.equal(await value('중심 주파수').inputValue(), '440')
    await shot()
    const wav = await wave('eq-filtered')
    const { output, codes } = await render()
    const mp4 = inspect(output)
    assert.equal(codes.length, 120)
    function check(signal, tol) {
      const left = 20 * Math.log10(signal[0][0] / clean[0][0])
      const right = 20 * Math.log10(signal[1][1] / clean[1][1])
      assert.ok(Math.abs(left - 9) < tol && Math.abs(right) < 0.75, JSON.stringify({ left, right }))
      assert.ok(signal[1][0] < 0.002 && signal[0][1] < 0.002)
      return [left, right]
    }
    const gains = { wav: check(wav, 0.1), mp4: check(mp4, 0.4) }
    await click('이퀄라이저 초기화')
    assert.equal(await preset.inputValue(), 'flat')
    await click('편집 명령')
    await page.getByLabel('편집 지시').fill('저음 잡음 줄이기')
    await click('변경 미리보기')
    await click('한 번에 적용')
    await click('명령 닫기')
    await open()
    assert.equal(await preset.inputValue(), 'rumble')
    await click('오디오 분리')
    await page.locator('.A1 .clip').click()
    await open()
    assert.equal(await preset.inputValue(), 'rumble')
    return { clean, wav, mp4, gains }
  },
  [file],
)
