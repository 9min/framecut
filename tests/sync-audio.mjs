import { delta, sources } from './audio-sources.mjs'
import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'
await project(
  'sync-audio',
  async ({ page, click, key, input, shot, render }) => {
    await click('클립 align-B.mp4')
    await key('Delete')
    await click('클립 align-A.mp4')
    await click('멀티캠 편집')
    await input('2번 싱크', -8)
    await click('2번 자동 싱크')
    const result = page.locator('.sync-suggestion')
    await result.getByText(/프레임|소리를 찾지|반복/).waitFor()
    const summary = await result.innerText()
    assert.match(summary, /\+37프레임/)
    assert.equal(await page.getByLabel('2번 싱크').inputValue(), '-8')
    await shot()
    await click('싱크 반영')
    assert.equal(await page.getByLabel('2번 싱크').inputValue(), '37')
    const at = async (f) => {
      await page.getByLabel('멀티캠 위치').fill(String(f))
      await page.locator('.cam-grid canvas[data-frame="' + f + '"]').waitFor()
    }
    await at(60)
    await key('2')
    await at(180)
    await key('1')
    await click('타임라인에 적용')
    await click('클립 align-B.mp4')
    await click('편집 명령')
    await page.getByPlaceholder('편집할 내용을 입력하세요').fill('2번 카메라 자동 싱크')
    await click('변경 미리보기')
    await page.getByRole('button', { name: '한 번에 적용' }).waitFor()
    await shot('-chat')
    await click('한 번에 적용')
    const { codes } = await render()
    assert.deepEqual(
      codes,
      Array.from({ length: 300 }, (_, i) => i + (i >= 60 && i < 180 ? 512 + delta : 0)),
    )
    return { summary, delta, frames: codes.length }
  },
  sources,
)
