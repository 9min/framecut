import { project } from './edit-kit.mjs'
import assert from 'node:assert/strict'
import { inspect, createRun } from './mic-fixture.mjs'
await project('pin-camera', async ({ page, jump, click, shot, key, input, render, folder }) => {
  const middle = await createRun(page, click, input, key, jump)
  await key('Shift+u')

  await shot('-mode')
  await click('2번 녹음 고정')
  const tags = page.locator('.V1 [data-mic]')
  await tags.first().waitFor()
  assert.deepEqual(await tags.allTextContents(), ['MIC 2', 'MIC 2', 'MIC 2'])
  await click('실행 취소')
  await tags.first().waitFor({ state: 'hidden' })
  await middle.click()
  await click('멀티캠 오디오')
  await click('2번 녹음 고정')
  await page.locator('.saved[title="저장됨"]').waitFor()
  await page.reload()
  await tags.first().waitFor()
  assert.deepEqual(await tags.allTextContents(), ['MIC 2', 'MIC 2', 'MIC 2'])
  await middle.click()
  await key('Shift+u')
  assert.equal(await page.getByRole('button', { name: '2번 녹음 고정' }).getAttribute('aria-pressed'), 'true')
  await shot('-pinned')
  await click('닫기')
  await key('Shift+m')
  assert.equal(await page.getByLabel('2번 마이크 미리 듣기').getAttribute('aria-pressed'), 'true')
  await click('취소')
  await jump(100)
  const wav = async (name) => {
    await click('내보내기')
    await click('WAV 오디오')
    const download = page.waitForEvent('download')
    await click('WAV로 저장')
    const path = folder + '/pin-' + name + '.wav'
    await (await download).saveAs(path)
    await page.locator('dialog').waitFor({ state: 'hidden' })
    return inspect(path, true)
  }
  const raw = await wav('original')
  const { output, codes } = await render()
  assert.deepEqual(
    codes,
    Array.from({ length: 240 }, (_, f) => (f < 30 || f >= 210 ? f : 512 + f + 1 + Math.round((f * 6) / 239))),
  )
  const aac = inspect(output, true)
  await middle.click()
  await page.locator('.flatten-cameras summary').click()
  await shot()
  await click('3개 일반 컷으로 변환')
  await page.locator('.A1 .clip').first().waitFor()
  assert.equal(await page.locator('.A1 .clip').count(), 1)
  assert.equal(await tags.count(), 0)
  const flat = await wav('flat')
  assert.equal(flat.pcm.equals(raw.pcm), true)
  return { frames: codes.length, wav: raw.maxMs, aac: aac.maxMs, flatBytes: raw.pcm.length }
})
