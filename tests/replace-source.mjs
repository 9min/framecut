import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { project } from './edit-kit.mjs'
await project('replace-source', async ({ page, btn, key, click, jump, total, shot, input, render }) => {
  await click('클립 B.mp4')
  await key('Delete')
  await total(10)
  await click('클립 A.mp4')
  await jump(60)
  await key('s')
  await page.locator('.V1 .clip[data-start="60"]').click()
  await jump(180)
  await key('s')
  const middle = page.locator('.V1 .clip[data-start="60"]')
  const id = await middle.getAttribute('data-clip')
  await middle.click()
  await page.locator('.tone summary').click()
  await input('노출 값', 0.2)
  await input('음량 값', -3)
  await input('페이드 인 초', 0.5)
  await jump(90)
  await click('B.mp4 미리보기')
  await input('원본 시작 프레임', 200)
  await click('선택 컷 교체')
  await page
    .getByRole('alert')
    .filter({ hasText: /20프레임/ })
    .waitFor()
  assert.ok(await btn('원본 교체 적용').isDisabled())
  await input('원본 시작 프레임', 10)
  await click('현재 프레임 맞춤')
  await page
    .getByRole('alert')
    .filter({ hasText: /20프레임/ })
    .waitFor()
  await input('원본 시작 프레임', 60)
  await page.locator('.fit-span.result').getByText('00:00:01:00 – 00:00:05:00').waitFor()
  await key('.')
  await page.locator('.replace-panel').waitFor()
  await page.waitForFunction(() => {
    const v = document.querySelector('dialog video')
    return v && !v.seeking && v.readyState >= 2 && Math.abs(v.currentTime - 2) < 0.001
  })
  assert.equal(await btn('현재 프레임 맞춤').getAttribute('aria-pressed'), 'true')
  await page
    .locator('.swap-mode')
    .evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)))
  await shot()
  await page.setViewportSize({ width: 390, height: 844 })
  const panel = page.locator('dialog')
  assert.ok(await panel.evaluate((n) => n.scrollWidth <= n.clientWidth + 1))
  await page.setViewportSize({ width: 1440, height: 900 })
  await click('원본 교체 적용')
  await btn('클립 B.mp4').waitFor()
  assert.equal(await middle.getAttribute('data-clip'), id)
  assert.equal(await page.locator('.V1 .clip').count(), 3)
  await click('실행 취소')
  assert.equal(await middle.getAttribute('aria-label'), '클립 A.mp4')
  await click('다시 실행')
  await page.locator('.saved[title="저장됨"]').waitFor()
  await page.reload()
  await btn('클립 B.mp4').click()
  assert.equal(await middle.getAttribute('data-clip'), id)
  await page.locator('.tone summary').click()
  assert.equal(await page.getByLabel('노출 값', { exact: true }).inputValue(), '0.2')
  assert.equal(await page.getByLabel('음량 값', { exact: true }).inputValue(), '-3')
  assert.equal(await page.getByLabel('페이드 인 초', { exact: true }).inputValue(), '0.5')
  await jump(90)
  await key('Shift+f')
  assert.equal(await page.getByLabel('원본 탐색').inputValue(), '60')
  await key('Escape')
  const { codes, output } = await render()
  assert.equal(codes.length, 300)
  for (let f = 0; f < 300; f++)
    assert.equal(codes[f], f < 60 || f >= 180 ? f : 512 + f - 30, '원본 번호 ' + f)
  const pcm = execFileSync('ffmpeg', [
    '-v',
    'error',
    '-ss',
    '3.5',
    '-t',
    '0.05',
    '-i',
    output,
    '-af',
    'pan=mono|c0=c0',
    '-ar',
    '48000',
    '-f',
    'f32le',
    '-',
  ])
  const samples = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.length / 4)
  const power = (hz) =>
    Math.hypot(
      ...[Math.sin, Math.cos].map((fn) =>
        samples.reduce((sum, x, i) => sum + x * fn((2 * Math.PI * hz * i) / 48000), 0),
      ),
    )
  const ratio = power(1100) / power(700)
  assert.ok(ratio > 50, String(ratio))
  return { frames: codes.length, replaced: 120, sourceIn: 30, anchor: 60, audioRatio: Math.round(ratio) }
})
