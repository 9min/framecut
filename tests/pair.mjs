import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { project } from './edit-kit.mjs'
await project(
  'pair',
  async ({ page, click, key, btn, shot, input, folder, jump }) => {
    const wav = async (name) => {
      const path = folder + '/pair-' + name + '.wav'
      await click('내보내기')
      await click('WAV 오디오')
      const job = page.waitForEvent('download')
      await click('WAV로 저장')
      await (await job).saveAs(path)
      await page.locator('dialog').waitFor({ state: 'hidden' })
      return readFileSync(path)
    }
    const sound = page.locator('.A1 .clip')
    const video = page.locator('.V1 .clip')
    await click('클립 A.mp4')
    await click('오디오 분리')
    await sound.waitFor()
    await input('음량 값', -4)
    await input('페이드 인 초', 1)
    await input('페이드 아웃 초', 2)
    await jump(135)
    await page.locator('.volume-ui summary').click()
    await click('음량 키프레임 추가')
    await input('음량 키프레임 값', -3)
    await page.locator('.volume-ui summary').click()
    const adjusted = await wav('adjusted')
    await input('시작 초', 1)
    await page.getByText('오디오 30f 늦음').waitFor()
    await btn('오디오 싱크 맞추기').scrollIntoViewIfNeeded()
    await shot('-drift')
    await click('V1 잠금')
    assert.ok(await btn('오디오 싱크 맞추기').isDisabled())
    await click('V1 잠금')
    await click('오디오 싱크 맞추기')
    assert.equal(await sound.getAttribute('data-start'), '0')
    await click('영상과 오디오 연결')
    await page.getByText('연결됨 · 싱크 일치').waitFor()
    await click('선택 1프레임 뒤로')
    assert.equal(await sound.getAttribute('data-start'), '1')
    assert.equal(await video.getAttribute('data-start'), '1')
    await key('Control+z')
    await page.waitForSelector('.saved[title="저장됨"]')
    await page.reload()
    await sound.waitFor()
    await sound.click()
    assert.equal(await page.locator('.clip.selected').count(), 2)
    await shot('-linked')
    await click('오디오 다시 합치기')
    await sound.waitFor({ state: 'detached' })
    assert.equal(await page.getByLabel('음량 값').inputValue(), '-4')
    const merged = await wav('merged')
    assert.ok(merged.equals(adjusted), 'rejoining changed audio')
    await key('Control+z')
    await sound.waitFor()
    await key('Control+Shift+z')
    assert.equal(await sound.count(), 0)
    return { drift: 30, linkedMove: 1, bytes: merged.length, identical: true }
  },
  ['A'],
)
