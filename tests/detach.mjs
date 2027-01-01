import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { project } from './edit-kit.mjs'
await project(
  'detach',
  async ({ page, click, key, input, shot, folder, jump }) => {
    async function wav(name) {
      await click('내보내기')
      await click('WAV 오디오')
      const dl = page.waitForEvent('download')
      await click('WAV로 저장')
      const dest = folder + '/detach-' + name + '.wav'
      await (await dl).saveAs(dest)
      await page.locator('dialog').waitFor({ state: 'hidden' })
      return readFileSync(dest)
    }
    await click('클립 A.mp4')
    await input('페이드 인 초', 1)
    await input('음량 값', -4)
    await click('오디오 트랙 믹서')
    await input('V1 게인 값', -3)
    await input('V1 밸런스 값', -42)
    await click('V1 솔로')
    await click('닫기')
    await jump(120)
    const before = await wav('before')
    assert.ok(before.length >= 48000 * 10 * 6 && before.subarray(100).some((x) => x))
    await click('오디오 분리')
    const audio = page.locator('.A2 .clip')
    await audio.locator('.music-wave').waitFor()
    assert.equal(await audio.locator('.strip').count(), 0)
    await shot()
    await key('Meta+z')
    assert.equal(await audio.count(), 0)
    await key('Meta+Shift+z')
    await audio.waitFor()
    await page.locator('.saved[title="저장됨"]').waitFor()
    await page.reload()
    await audio.locator('.music-wave').waitFor()
    const after = await wav('after')
    assert.ok(after.equals(before), '분리 전후 WAV 불일치')
    await audio.click()
    await jump(120)
    await key('s')
    assert.equal(await page.locator('.A2 .clip').count(), 2)
    assert.equal(await page.locator('.V1 .clip').count(), 1)
    await click('A2 켜기/끄기')
    const silence = await wav('mute')
    assert.ok(
      silence.subarray(100).every((x) => x === 0),
      '영상의 내장 음향이 중복 재생됨',
    )
    await click('A.mp4 미리보기')
    await page.getByLabel('대상 트랙').selectOption('A1')
    await click('트랙 끝에 추가')
    await page.locator('.A1 .music-wave').waitFor()
    assert.equal(await page.locator('.V1 .clip').count(), 1)
    return {
      soundOnly: true,
      frames: 300,
      matchedWavBytes: before.length,
      independentSplit: true,
      noDuplicate: true,
    }
  },
  ['A'],
)
