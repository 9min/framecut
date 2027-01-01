import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { project } from './edit-kit.mjs'
await project('independent', async ({ page, key, input, click, btn, shot, render, folder }) => {
  await click('클립 A.mp4')
  await input('길이 초', 2)
  await click('클립 B.mp4')
  await input('시작 초', 2)
  await input('길이 초', 2)
  await key('Control+a')
  const nest = async (name) => {
    await key('Shift+n')
    await page.getByLabel('시퀀스 이름').fill(name)
    await click('중첩 만들기')
    await btn('클립 ' + name).waitFor()
  }
  await nest('시작')
  await nest('인터뷰')
  await click('인터뷰 시퀀스 추가')
  const clips = page.locator('.clip[data-sequence]')
  await clips.nth(1).waitFor()
  await clips.nth(1).click()
  const target = await clips.nth(1).getAttribute('data-clip')
  await click('독립 사본 만들기')
  await page.getByLabel('독립 사본 이름').fill('시작')
  assert.ok(await btn('사본으로 교체').isDisabled())
  await page.getByLabel('독립 사본 이름').fill('인터뷰 짧은 버전')
  await shot('-dialog')
  await click('사본으로 교체')
  const other = btn('클립 인터뷰 짧은 버전')
  await other.waitFor()
  assert.equal(await other.getAttribute('data-clip'), target)
  await click('실행 취소')
  assert.equal(await btn('클립 인터뷰').count(), 2)
  await click('다시 실행')
  await other.dblclick()
  await btn('클립 시작 사본').dblclick()
  await click('클립 A.mp4')
  await key('Delete')
  assert.equal(await btn('클립 A.mp4').count(), 0)
  await click('상위 시퀀스로')
  await click('상위 시퀀스로')
  await other.waitFor()
  await click('프로젝트 메뉴')
  const dl = page.waitForEvent('download')
  await click('원본 포함 백업')
  const backup = folder + '/independent.framecut'
  await (await dl).saveAs(backup)
  await page.getByTestId('archive').setInputFiles(backup)
  await page.locator('output').filter({ hasText: '프로젝트를 열었습니다' }).waitFor()
  await other.waitFor()
  assert.equal(await page.locator('.asset').count(), 2)
  assert.equal(await page.locator('.seq-bin .seq-append').count(), 4)
  await shot()
  const { codes, output } = await render()
  assert.deepEqual(
    codes,
    Array.from({ length: 240 }, (_, i) => (i < 60 ? i : i >= 120 && i < 180 ? 0 : 512 + (i % 60))),
  )
  const pcm = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', output, '-vn', '-ac', '1', '-ar', '48000', '-f', 'f32le', '-'],
    { maxBuffer: 4 * 1024 * 1024 },
  )
  const samples = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.length / 4)
  const peaks = [0, 2, 4, 6].map((start) =>
    samples
      .subarray(start * 48000 + 9600, (start + 2) * 48000 - 9600)
      .reduce((peak, x) => Math.max(peak, Math.abs(x)), 0),
  )
  assert.ok(peaks[0] > 0.01 && peaks[1] > 0.01 && peaks[2] < 0.0001 && peaks[3] > 0.01, JSON.stringify(peaks))
  return { placements: 2, frames: codes.length, sequences: 4, peaks }
})
