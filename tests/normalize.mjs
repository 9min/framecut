import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { project } from './edit-kit.mjs'
await project('normalize', async ({ page, click, btn, key, input, shot, folder }) => {
  const result = page.locator('.peak-preview > div')
  const open = async () => {
    await click('피크 정규화')
    await result.first().waitFor()
  }
  const exportWav = async (name) => {
    await click('내보내기')
    await click('WAV 오디오')
    const dl = page.waitForEvent('download')
    await click('WAV로 저장')
    const output = folder + '/norm-' + name + '.wav'
    await (await dl).saveAs(output)
    await page.locator('dialog').waitFor({ state: 'hidden' })
    const data = execFileSync('ffmpeg', ['-v', 'error', '-i', output, '-f', 'f32le', 'pipe:1'], {
      maxBuffer: 16 * 1024 * 1024,
    })
    const pcm = new Float32Array(data.buffer, data.byteOffset, data.length / 4)
    assert.equal(pcm.length, 1920000)
    const peaks = [0, 0]
    for (let i = 0; i < pcm.length; i++) {
      const n = +(i >= 960000)
      peaks[n] = Math.max(peaks[n], Math.abs(pcm[i]))
    }
    return peaks.map((v) => 20 * Math.log10(v))
  }
  await click('클립 B.mp4')
  await input('음량 값', -6)
  await click('클립 A.mp4')
  await open()
  await click('-3')
  assert.match(await result.innerText(), /→ -3.0 dBFS/)
  await click('취소')
  await key('Meta+a')
  await open()
  assert.equal(await result.count(), 2)
  await click('-6')
  await click('상대 음량 유지')
  assert.equal(await btn('상대 음량 유지').getAttribute('aria-pressed'), 'true')
  await shot('-group')
  await click('게인 적용')
  const relative = await exportWav('relative')
  assert.ok(Math.abs(relative[0] + 6) < 0.02 && Math.abs(relative[1] + 12) < 0.25, JSON.stringify(relative))
  await key('Meta+z')
  await open()
  await input('목표 피크', -2.5)
  await shot()
  await click('게인 적용')
  await page.waitForSelector('.saved[title="저장됨"]')
  await page.reload()
  await btn('클립 A.mp4').waitFor()
  const individual = await exportWav('single')
  assert.ok(
    individual.every((x) => Math.abs(x + 2.5) < 0.02),
    JSON.stringify(individual),
  )
  assert.equal(await page.locator('.clip.selected').count(), 2)
  await click('편집 명령')
  await page.getByLabel('편집 지시').fill('피크 정규화 -1 dBFS')
  await click('변경 미리보기')
  await page.getByText('피크 정규화 · 2개 변경 · 0개 유지').waitFor()
  assert.equal(await page.getByText(/클립 피크 .*→ -1.0 dBFS/).count(), 2)
  await click('한 번에 적용')
  await click('명령 닫기')
  await open()
  assert.equal(await result.count(), 2)
  for (const text of await result.allInnerTexts()) assert.match(text, /-1.0 dBFS → -1.0 dBFS/)
  return { relative, individual, textTargetDb: -1 }
})
