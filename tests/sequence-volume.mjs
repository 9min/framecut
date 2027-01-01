import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { project } from './edit-kit.mjs'

function peaks(file, tolerance) {
  const data = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', file, '-af', 'pan=mono|c0=c0', '-ar', '48000', '-f', 'f32le', 'pipe:1'],
    { maxBuffer: 4096000 },
  )
  const samples = new Float32Array(data.buffer, data.byteOffset, data.byteLength / 4)
  const mean = (t) => {
    let sum = 0
    for (let j = -480; j < 480; j++) sum += samples[Math.round(t * 48000) + j] ** 2
    return 10 * Math.log10(sum)
  }
  const measured = [0.525, 1.525, 2.525, 3.525].map((t) => +(mean(t) - mean(t + 4)).toFixed(3))
  for (const [i, wanted] of [-11.747, -9, -9, -12.208].entries())
    assert.ok(Math.abs(measured[i] - wanted) < tolerance, JSON.stringify({ measured, wanted }))
  return measured
}

await project(
  'sequence-volume',
  async ({ page, key, btn, click, jump, shot, input, folder, render }) => {
    await click('클립 A.mp4')
    await input('길이 초', 4)
    await key('Shift+n')
    await page.getByLabel('시퀀스 이름').fill('현장음')
    await click('중첩 만들기')
    await click('현장음 시퀀스 추가')
    const refs = page.locator('.clip[data-sequence]')
    await refs.nth(1).waitFor()
    const first = page.locator('.clip[data-sequence][data-start="0"]')
    await first.click()
    await jump(0)
    assert.equal(await btn('오디오 분리').count(), 0)
    await input('음량 값', -3)
    await input('페이드 인 초', 1)
    await input('페이드 아웃 초', 1)
    await page.locator('.volume-ui summary').click()
    await click('음량 키프레임 추가')
    await jump(30)
    await input('음량 키프레임 값', -6)
    await jump(90)
    await click('음량 키프레임 추가')
    await jump(119)
    await input('음량 키프레임 값', 0)
    await jump(60)
    await page.locator('.volume-ui svg[role="img"]').scrollIntoViewIfNeeded()
    assert.equal(await page.locator('.volume-ui circle').count(), 4)
    assert.equal(await page.locator('.placement-curve').count(), 1)
    await shot()
    await key('s')
    assert.equal(await refs.count(), 3)
    await page.locator('.saved[title="저장됨"]').waitFor()
    await page.reload()
    const copy = page.locator('.clip[data-sequence][data-start="120"]')
    await copy.click()
    assert.equal(await page.locator('.placement-curve').count(), 2)
    assert.equal(await copy.locator('.placement-curve').count(), 0)
    for (const label of ['음량 값', '페이드 인 초', '페이드 아웃 초'])
      assert.equal(Number(await page.getByLabel(label, { exact: true }).inputValue()), 0)
    await first.click()
    assert.equal(Number(await page.getByLabel('음량 값', { exact: true }).inputValue()), -3)
    await click('내보내기')
    await click('WAV 오디오')
    const dl = page.waitForEvent('download', { timeout: 45000 })
    await click('WAV로 저장')
    const wav = folder + '/sequence-volume.wav'
    await (await dl).saveAs(wav)
    await page.locator('dialog').waitFor({ state: 'hidden' })
    const pcm = peaks(wav, 0.04)
    const { codes, output } = await render()
    assert.deepEqual(
      codes,
      Array.from({ length: 240 }, (_, i) => i % 120),
    )
    return { pcm, aac: peaks(output, 0.4), frames: codes.length }
  },
  ['A'],
)
