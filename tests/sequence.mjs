import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { project } from './edit-kit.mjs'
await project('sequence', async ({ page, click, key, jump, input, btn, shot, render, folder }) => {
  await click('클립 A.mp4')
  await input('길이 초', 4)
  await click('클립 B.mp4')
  await input('시작 초', 4)
  await input('길이 초', 4)
  await jump(0)
  await key('Shift+l')
  await click('흑백')
  await jump(63)
  await key('Control+a')
  await click('시퀀스 중첩')
  await page.getByLabel('시퀀스 이름').fill('인터뷰')
  await click('중첩 만들기')
  const placed = page.locator('.clip[data-sequence]')
  await placed.waitFor()
  await click('실행 취소')
  assert.equal(await placed.count(), 0)
  await click('다시 실행')
  await placed.waitFor()
  await click('인터뷰 시퀀스 추가')
  await placed.nth(1).waitFor()
  await input('음량 값', -6)
  const rgb = async (f) => {
    await jump(f)
    return page
      .locator('.stage canvas')
      .evaluate((c) =>
        Array.from(c.getContext('2d').getImageData(c.width * 0.3, c.height * 0.71, 1, 1).data).slice(0, 3),
      )
  }
  const gray = (x) => Math.max(...x) - Math.min(...x) < 4
  assert.ok(gray(await rgb(175)))
  await jump(301)
  await click('시퀀스 열기')
  await btn('상위 시퀀스로').waitFor()
  await page.locator('.stage canvas[data-frame="61"]').waitFor()
  await click('클립 조정 레이어')
  await input('길이 초', 4)
  await shot('-inside')
  await page.locator('.saved[title="저장됨"]').waitFor()
  await page.reload()
  await btn('상위 시퀀스로').waitFor()
  await click('상위 시퀀스로')
  assert.ok(gray(await rgb(25)))
  assert.equal(gray(await rgb(135)), false)
  assert.ok(gray(await rgb(265)))
  assert.equal(gray(await rgb(375)), false)
  await placed.first().dblclick()
  await btn('상위 시퀀스로').waitFor()
  await click('프로젝트 메뉴')
  const dl = page.waitForEvent('download')
  await click('원본 포함 백업')
  const file = folder + '/sequence.framecut'
  await (await dl).saveAs(file)
  await page.getByTestId('archive').setInputFiles(file)
  await page.locator('output').filter({ hasText: '프로젝트를 열었습니다' }).waitFor()
  await placed.nth(1).waitFor()
  await placed.first().click()
  await jump(129)
  await shot()
  await key('Shift+f')
  await page.getByLabel('원본 탐색').waitFor()
  await page.waitForFunction(() => document.querySelector('[aria-label="원본 탐색"]').value === '9')
  await key('Shift+r')
  const hits = page.locator('.source-uses > button')
  await hits.nth(1).waitFor()
  assert.equal(await hits.count(), 2)
  assert.match(await hits.nth(1).innerText(), /인터뷰/)
  await shot('-uses')
  await hits.nth(1).click()
  await page.locator('.stage canvas[data-frame="369"]').waitFor()
  assert.ok(await placed.nth(1).evaluate((x) => x.classList.contains('selected')))
  const { codes, output } = await render()
  assert.deepEqual(
    codes,
    Array.from({ length: 480 }, (_, f) => (f % 120) + (f % 240 >= 120 ? 512 : 0)),
  )
  const raw = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', output, '-af', 'pan=mono|c0=c0', '-ar', '48000', '-f', 'f32le', '-'],
    { maxBuffer: 6e6 },
  )
  const pcm = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4)
  const level = (second, hz) =>
    Math.hypot(
      ...[Math.sin, Math.cos].map((fn) =>
        pcm
          .subarray(second * 48000, (second + 0.05) * 48000)
          .reduce((sum, x, i) => sum + x * fn((2 * Math.PI * hz * i) / 48000), 0),
      ),
    )
  const db = []
  for (const [t, hz, bad] of [
    [1.5, 700, 1100],
    [5.5, 1100, 700],
  ]) {
    assert.ok(level(t, hz) > 50 * level(t, bad))
    const gain = 20 * Math.log10(level(t + 8, hz) / level(t, hz))
    assert.ok(Math.abs(gain + 6) < 0.25, String(gain))
    db.push(gain)
  }
  return { frames: codes.length, sharedEdits: 2, innerClips: 3, restored: true, gains: db }
})
