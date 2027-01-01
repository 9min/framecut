import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'
await project('marker-list', async ({ page, btn, click, key, jump, shot, input }) => {
  const saved = () => page.locator('.saved[title="저장됨"]').waitFor()
  const read = async () => {
    await saved()
    return page.evaluate(async () => (await (await import('/src/store.ts')).restore()).project.markers)
  }
  await saved()
  const all = await page.evaluate(async () => {
    const { restore, save } = await import('/src/store.ts')
    const s = await restore()
    s.project.markers = Array.from({ length: 20 }, (_, i) => 15 + i * 30)
    s.revision++
    await save(s, {})
    return s.project.markers
  })
  await page.reload()
  await page.waitForSelector('canvas[data-frame]')
  await jump(45)
  await key('i')
  await jump(165)
  await key('o')
  await jump(47)
  await key('Alt+m')
  await click('IN·OUT 선택')
  await click('첫 마커를 재생 위치에 맞추기')
  await btn('4개 이동').waitFor()
  await shot()
  const field = page.getByLabel('마커 이동 프레임')
  await field.fill('30')
  await page.getByRole('alert').filter({ hasText: '겹칩니다' }).waitFor()
  assert.ok(await btn('4개 이동').isDisabled())
  await field.fill('2')
  await click('4개 이동')
  const shifted = await read()
  assert.deepEqual(
    shifted,
    all.map((f) => (f >= 45 && f < 165 ? f + 2 : f)),
  )
  await key('Control+z')
  assert.deepEqual(await read(), all)
  await click('마커 목록 (Alt+M)')
  await input('찾을 마커 번호', 10)
  await btn('마커 15 선택').click({ modifiers: ['Shift'] })
  await click('간격 정리')
  await btn('2개 정리').waitFor()
  await page.setViewportSize({ width: 390, height: 740 })
  const fits = await page
    .locator('dialog')
    .evaluate((d) =>
      [d, ...d.querySelectorAll('.mark-manager,.mark-row,.mark-change')].every(
        (el) => el.scrollWidth <= el.clientWidth + 1,
      ),
    )
  assert.ok(fits)
  await btn('2개 정리').scrollIntoViewIfNeeded()
  await shot('-mobile')
  await click('2개 정리')
  await page.setViewportSize({ width: 1440, height: 900 })
  assert.deepEqual(
    await read(),
    all.filter((_, i) => i !== 10 && i !== 12),
  )
  await key('Control+z')
  await key('Alt+m')
  await click('마커 3 선택')
  await click('마커 6까지 선택')
  await click('삭제')
  await click('4개 삭제')
  const removed = await read()
  assert.deepEqual(
    removed,
    all.filter((_, i) => i < 2 || i > 5),
  )
  await key('Control+z')
  await key('Alt+m')
  await click('다음 마커 페이지')
  await click('00:00:09:15로 이동')
  await page.waitForSelector('.stage canvas[data-frame="285"]')
  assert.deepEqual(await read(), all)
  return { shifted, removed, count: all.length }
})
