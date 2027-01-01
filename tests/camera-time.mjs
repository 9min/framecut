import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { project } from './edit-kit.mjs'
const audio = (file) =>
  execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', file, '-map', '0:a', '-ac', '2', '-ar', '48000', '-f', 'f32le', 'pipe:1'],
    { maxBuffer: 4096000 },
  )
await project('camera-time', async ({ page, key, click, btn, jump, input, shot, render }) => {
  await click('클립 B.mp4')
  await key('Delete')
  await click('클립 A.mp4')
  await input('길이 초', 8)
  await jump(0)
  const before = await render('-master')
  await click('클립 A.mp4')
  await key('Shift+m')
  const slider = page.getByLabel('멀티캠 위치')
  const screen = (frame, camera) =>
    page.locator('canvas[data-position="' + frame + '"][data-camera="' + camera + '"]').waitFor()
  const seek = async (f, c) => {
    await slider.fill(String(f))
    await screen(f, c)
  }
  await seek(30, 1)
  await key('2')
  await seek(210, 2)
  await key('1')
  await click('2번 두 지점 싱크')
  await input('2번 시작 싱크', 1)
  await input('2번 끝 싱크', 150)
  await page.getByRole('alert').filter({ hasText: '원본 구간' }).waitFor()
  assert.ok(await btn('타임라인에 적용').isDisabled())
  await input('2번 끝 싱크', 7)
  assert.ok(await btn('타임라인에 적용').isEnabled())
  await click('2번 싱크 시작 위치 보기')
  await screen(0, 1)
  await click('2번 싱크 끝 위치 보기')
  await screen(239, 1)
  await seek(180, 2)
  const observed = await page.locator('canvas[data-position="180"]').evaluate((canvas) => {
    const ctx = canvas.getContext('2d')
    let value = 0
    for (let bit = 0; bit < 10; bit++)
      if (ctx.getImageData(20 + 27 * bit, 20, 1, 1).data[0] > 128) value += 1 << bit
    return value
  })
  assert.equal(observed, 512 + 180 + 1 + Math.round((6 * 180) / 239))
  await shot()
  await click('차이 초기화')
  assert.equal(await page.getByLabel('2번 끝 싱크', { exact: true }).inputValue(), '1')
  await input('2번 끝 싱크', 7)
  await click('타임라인에 적용')
  assert.equal(await page.locator('.V1 .clip').count(), 3)
  await click('실행 취소')
  assert.equal(await page.locator('.V1 .clip').count(), 1)
  await click('다시 실행')
  await page.locator('.saved[title="저장됨"]').waitFor()
  await page.reload()
  await page.locator('.V1 .clip').nth(1).click()
  await key('Shift+m')
  await click('2번 두 지점 싱크')
  assert.equal(await page.getByLabel('2번 시작 싱크', { exact: true }).inputValue(), '1')
  assert.equal(await page.getByLabel('2번 끝 싱크', { exact: true }).inputValue(), '7')
  await page.setViewportSize({ width: 390, height: 740 })
  const width = await page.locator('.camera-room').evaluate((e) => [e.scrollWidth, e.clientWidth])
  assert.ok(width[0] <= width[1] + 1, JSON.stringify(width))
  await page.locator('.sync-ends').scrollIntoViewIfNeeded()
  await shot('-narrow')
  await page.setViewportSize({ width: 1440, height: 900 })
  await click('취소')
  const after = await render('-corrected')
  assert.deepEqual(
    after.codes,
    Array.from({ length: 240 }, (_, f) => (f < 30 || f >= 210 ? f : 512 + f + 1 + Math.round((6 * f) / 239))),
  )
  const a = audio(before.output)
  assert.ok(a.equals(audio(after.output)))
  return {
    frames: after.codes.length,
    probe: observed,
    master: a.length / 8,
    initial: 1,
    last: 7,
    restored: true,
  }
})
