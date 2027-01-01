import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'
await project('tempo', async ({ page, click, key, jump, btn, shot }) => {
  await jump(86)
  await key('m')
  await jump(32)
  await key('i')
  await jump(318)
  await key('o')
  const existing = await page.locator('.marker').count()
  assert.equal(existing, 1)
  await click('가져오기 옵션')
  await click('마커에 자동 배치')
  await click('BPM 간격')
  await click('모두 추가')
  await page.getByLabel('끝까지 순서 반복').check()
  await page.getByLabel('컷 시작점에 마커 추가').check()
  const bpm = page.getByLabel('배치 BPM')
  await bpm.fill('0')
  await page.getByRole('alert').filter({ hasText: 'BPM' }).waitFor()
  assert.ok(await btn('자동 배치').isDisabled())
  await bpm.fill('120')
  await btn('5컷 배치').waitFor()
  await page.getByLabel('컷당 박 수').selectOption('2')
  await btn('10컷 배치').waitFor()
  await page.getByLabel('끝에 절반 미만이 남으면 앞 컷에 합치기').uncheck()
  await page.getByLabel('컷당 박 수').selectOption('4')
  await bpm.fill('105')
  await btn('5컷 배치').waitFor()
  await page.getByLabel('끝에 절반 미만이 남으면 앞 컷에 합치기').check()
  await btn('4컷 배치').waitFor()
  await shot()
  await page.setViewportSize({ width: 390, height: 740 })
  await shot('-mobile')
  assert.ok(await page.locator('dialog').evaluate((d) => d.scrollWidth <= d.clientWidth + 1))
  await page.setViewportSize({ width: 1440, height: 900 })
  // Control only the tap clock for this sequence. Restore the browser clock
  // before the first React update is painted.
  for (let i = 0; i < 5; i++)
    await btn('탭 템포').evaluate((el, n) => {
      try {
        performance.now = () => 800000 + n * 500
        el.click()
      } finally {
        delete performance.now
      }
    }, i)
  await page.waitForFunction(() => document.querySelector('[aria-label="배치 BPM"]').value === '120')
  await bpm.fill('105')
  await click('4컷 배치')
  const top = page.locator('.V2 .clip')
  await top.first().waitFor()
  const starts = await top.evaluateAll((cs) => cs.map((c) => Number(c.dataset.start)).sort((a, b) => a - b))
  assert.deepEqual(starts, [32, 101, 169, 238])
  assert.equal(await page.locator('.marker').count(), 5)
  await key('Control+z')
  await top.first().waitFor({ state: 'hidden' })
  assert.equal(await page.locator('.marker').count(), 1)
  return { starts, existing, tap: 120 }
})
