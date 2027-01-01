import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
const b = await chromium.launch({ channel: 'chrome' })
const folder = '.loop/evidence/' + (process.env.RUN || '006')
mkdirSync(folder, { recursive: true })
const page = await b.newPage({ viewport: { width: 1440, height: 900 } })
page.on('pageerror', (e) => console.log(e.message))
page.setDefaultTimeout(8000)
const btn = (name) => page.getByRole('button', { name, exact: true })
try {
  await page.goto('http://127.0.0.1:5180')
  await btn('프로젝트 메뉴').click()
  await btn('새 프로젝트').click()
  await page.locator('input[multiple]').setInputFiles(['.loop/media/A.mp4', '.loop/media/B.mp4'])
  await page.locator('.V1 .clip').nth(1).waitFor()
  await btn('편집 명령').click()
  await btn('무음 정리').click()
  await btn('변경 미리보기').click()
  await btn('한 번에 적용').waitFor()
  const check = page.getByRole('checkbox')
  assert.equal(await check.count(), 9)
  await check.nth(1).uncheck()
  await page.waitForTimeout(180)
  const expected = await page.locator('.assistant-body p').nth(1).innerText()
  await btn('한 번에 적용').click()
  const newLength = await page.locator('.times span').last().textContent()
  assert.ok(expected.endsWith(newLength))
  assert.equal(await page.locator('.V1 .clip').count(), 10)
  await btn('명령 실행 취소').click()
  assert.equal(await page.locator('.V1 .clip').count(), 2)
  await btn('빠른 명령').click()
  await page
    .getByLabel('편집 지시')
    .fill('3초부터 5초까지 리플 삭제\n7초부터 9초까지 자막 컷 너머의 소리\nB.mp4 음량 -6dB')
  await btn('변경 미리보기').click()
  await btn('한 번에 적용').waitFor()
  await page.screenshot({ path: folder + '/quick.png' })
  await btn('한 번에 적용').click()
  await btn('내보내기').click()
  const dl = page.waitForEvent('download', { timeout: 45000 })
  await btn('MP4로 저장').click()
  await (await dl).saveAs(folder + '/commands.mp4')
  writeFileSync(
    folder + '/commands.json',
    execFileSync('node', ['scripts/verify.mjs', folder + '/commands.mp4']),
  )
  console.log('PASS · 9 silent ranges, retained 2nd ·', newLength, '· 540 frames via local natural commands')
} catch (e) {
  console.log(await page.locator('.warning').allTextContents())
  await page.screenshot({ path: folder + '/failure.png' })
  throw e
} finally {
  await b.close()
}
