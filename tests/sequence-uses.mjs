import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'
await project('sequence-uses', async ({ page, click, key, jump, btn, input, shot }) => {
  await click('클립 A.mp4')
  await input('길이 초', 4)
  await click('클립 B.mp4')
  await input('시작 초', 4)
  await input('길이 초', 4)
  const current = (n) => page.locator('.stage canvas[data-frame="' + n + '"]').waitFor()
  const nest = async (name) => {
    await key('Control+a')
    await click('시퀀스 중첩')
    await page.getByLabel('시퀀스 이름').fill(name)
    await click('중첩 만들기')
    await page.locator('.clip[data-sequence]').first().waitFor()
  }
  await jump(20)
  await nest('현장')
  await click('현장 시퀀스 추가')
  const parts = page.locator('.V1 .clip[data-sequence]')
  await parts.nth(1).waitFor()
  await jump(270)
  await key('s')
  await parts.nth(2).waitFor()
  await parts.nth(2).click()
  await jump(301)
  await click('시퀀스 열기')
  await current(61)
  await nest('인터뷰')
  await click('시퀀스 열기')
  await current(61)
  await jump(91)
  await click('시퀀스 경로')
  await click('현재 시퀀스 사용 위치')
  const rows = page.locator('.usage-row')
  const times = () => rows.evaluateAll((els) => els.map((e) => [Number(e.dataset.at), e.dataset.match]))
  await rows.nth(2).waitFor()
  assert.deepEqual(await times(), [
    [91, 'true'],
    [240, 'false'],
    [331, 'true'],
  ])
  await shot()
  await page.getByLabel(/이 장면만/).check()
  assert.deepEqual(await times(), [
    [91, 'true'],
    [331, 'true'],
  ])
  await input('시퀀스 안의 프레임', 5)
  assert.deepEqual(await times(), [
    [5, 'true'],
    [245, 'true'],
  ])
  await page.setViewportSize({ width: 390, height: 650 })
  await shot('-narrow')
  assert.ok(await page.locator('.usage-list').evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
  await page.setViewportSize({ width: 1440, height: 900 })
  await click('2번 배치로 이동')
  await current(245)
  assert.equal(await parts.nth(1).getAttribute('aria-pressed'), 'true')
  await click('시퀀스 사용 위치')
  await rows.nth(2).waitFor()
  assert.deepEqual(await times(), [
    [5, 'true'],
    [245, 'true'],
    [270, 'false'],
  ])
  await input('시퀀스 안의 프레임', 92)
  await click('3번 배치로 이동')
  await current(332)
  assert.equal(await parts.nth(2).getAttribute('aria-pressed'), 'true')
  await click('실행 취소')
  await current(91)
  await btn('시퀀스 경로').waitFor()
  return { rows: 3, matches: 2, second: 245, last: 332, undo: 91 }
})
