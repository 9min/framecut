import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'
await project('fit-sequence', async ({ page, click, input, key, shot, render, btn }) => {
  await click('클립 A.mp4')
  await input('길이 초', 4)
  await click('클립 B.mp4')
  await input('시작 초', 4)
  await input('길이 초', 2)
  await click('클립 A.mp4')
  await key('Shift+n')
  await page.getByLabel('시퀀스 이름').fill('인터뷰')
  await click('중첩 만들기')
  const current = btn('클립 인터뷰')
  const rest = btn('클립 B.mp4')
  const length = async (n) => {
    await current.click()
    await click('시퀀스 열기')
    await click('클립 A.mp4')
    await input('길이 초', n)
    await click('상위 시퀀스로')
    await current.waitFor()
    await page.locator('.fit-sequence summary').click()
  }
  const check = async (n) => assert.equal(Number(await rest.getAttribute('data-start')), n)
  const place = async () => {
    await page.getByLabel('뒤 컷 함께 이동').check()
    await click('배치 길이 맞추기')
    await page.locator('.fit-sequence').waitFor({ state: 'hidden' })
  }
  await length(2)
  await check(120)
  await place()
  await check(60)
  await click('실행 취소')
  await check(120)
  await click('다시 실행')
  await check(60)
  await length(5)
  assert.ok(await btn('배치 길이 맞추기').isDisabled())
  await page.locator('.fit-length [role=alert]').waitFor()
  await shot('-collision')
  await page.getByLabel('뒤 컷 함께 이동').check()
  await shot()
  await click('배치 길이 맞추기')
  await check(150)
  await page.locator('.saved[title="저장됨"]').waitFor()
  await page.reload()
  await current.waitFor()
  await check(150)
  const { codes } = await render()
  assert.deepEqual(
    codes,
    Array.from({ length: 210 }, (_, f) => (f < 150 ? f : f - 150 + 512)),
  )
  return { shift: [120, 60, 150], frames: codes.length }
})
