import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
const origin = process.env.FRAMECUT_BUILD === '1' ? 'http://127.0.0.1:5196' : 'http://127.0.0.1:5180'
const folder = '.loop/evidence/' + (process.env.RUN || '002')
mkdirSync(folder, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.setDefaultTimeout(8000)
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (msg) => {
  if (msg.type() === 'error') console.warn(msg.text().slice(0, 180))
})
const btn = (name) => page.getByRole('button', { name, exact: true })
const jump = async (sec) => {
  await btn('재생 위치').click()
  const input = page.getByRole('textbox', { name: '재생 위치' })
  await input.fill(String(sec))
  await input.press('Enter')
  await page.locator('canvas[data-frame="' + sec * 30 + '"]').waitFor()
}
async function total(t) {
  await page
    .getByText('00:00:' + t + ':00', { exact: true })
    .first()
    .waitFor()
}
try {
  await page.goto(origin)
  await page.locator('canvas[data-frame]').waitFor()
  await btn('프로젝트 메뉴').click()
  await btn('새 프로젝트').click()
  await page.locator('input[type=file][multiple]').setInputFiles(['.loop/media/A.mp4', '.loop/media/B.mp4'])
  await total(20)
  await jump(3)
  await btn('분할 (S)').click()
  assert.equal(await page.locator('.V1 .clip').count(), 3)
  await btn('실행 취소').click()
  assert.equal(await page.locator('.V1 .clip').count(), 2)
  await page.keyboard.press('i')
  await jump(5)
  await page.keyboard.press('o')
  await btn('리플 삭제 (Shift+Delete)').click()
  await total(18)
  await btn('실행 취소').click()
  await total(20)
  await btn('다시 실행').click()
  await total(18)
  await jump(7)
  await page.keyboard.press('i')
  await jump(9)
  await page.keyboard.press('o')
  await btn('자막 추가 (T)').click()
  const caption = page.getByRole('textbox', { name: '자막 내용' })
  await caption.fill('컷 너머의 소리')
  await caption.press('Tab')
  await page.locator('.T1 .clip').getByText('컷 너머의 소리').waitFor()
  await btn('클립 B.mp4').click()
  const gain = page.getByRole('spinbutton', { name: '음량 값' })
  await gain.fill('-6')
  await gain.press('Enter')
  await page.locator('.saved[title="저장됨"]').waitFor()
  await page.reload()
  await total(18)
  assert.equal(await gain.inputValue(), '-6')
  await jump(8)
  await page.waitForTimeout(150)
  await page.screenshot({ path: folder + '/m1.png' })
  await btn('내보내기').click()
  await btn('MP4로 저장').click()
  const dl = await page.waitForEvent('download', { timeout: 50000 })
  const output = folder + '/m1.mp4'
  await dl.saveAs(output)
  const result = execFileSync('node', ['scripts/verify.mjs', output])
  writeFileSync(folder + '/verify.json', result)
  await btn('프로젝트 메뉴').click()
  const backup = page.waitForEvent('download')
  await btn('원본 포함 백업').click()
  const path = folder + '/m1.framecut'
  await (await backup).saveAs(path)
  await btn('프로젝트 메뉴').click()
  await btn('여행 필름 샘플 열기').click()
  await total(30)
  await btn('프로젝트 메뉴').click()
  await page.locator('dialog button').filter({ hasText: '00:00:18:00' }).click()
  await total(18)
  const blank = await browser.newPage()
  let readers = 0,
    offline = true,
    blocked = 0
  const packed = process.env.FRAMECUT_BUILD === '1'
  if (packed)
    await blank.route(/\/assets\/read-archive-[^/]+\.js(\?.*)?$/, async (route) => {
      readers++
      if (offline) return route.abort('internetdisconnected')
      await route.continue()
    })
  await blank.goto(origin)
  await blank.locator('canvas[data-frame]').waitFor()
  if (packed) {
    assert.equal(readers, 0)
    await blank.getByTestId('archive').setInputFiles(path)
    await blank.getByText(/백업 복원 도구를 열 수 없습니다/).waitFor()
    assert.equal(await blank.locator('.V1 .clip').count(), 6)
    blocked = readers
    assert.ok(blocked > 0)
    offline = false
  }
  await blank.getByTestId('archive').setInputFiles(path)
  await blank.getByText('00:00:18:00', { exact: true }).first().waitFor({ timeout: 8000 })
  await blank.waitForSelector('.saved[title="저장됨"]')
  if (packed) assert.equal(readers, blocked + 1)
  await blank.reload()
  await blank.getByText('컷 너머의 소리', { exact: true }).waitFor()
  await blank.getByRole('button', { name: '내보내기', exact: true }).click()
  const copied = blank.waitForEvent('download', { timeout: 30000 })
  await blank.getByRole('button', { name: 'MP4로 저장', exact: true }).click()
  await (await copied).saveAs(folder + '/restored.mp4')
  writeFileSync(
    folder + '/restored.json',
    execFileSync('node', ['scripts/verify.mjs', folder + '/restored.mp4']),
  )
  await blank.close()
  assert.deepEqual(errors, [])
  console.log('PASS M1 ·', output, JSON.parse(result).framesChecked, 'frames')
} catch (e) {
  console.error(
    errors,
    await page.locator('output').allTextContents(),
    await page.locator('dialog p').allTextContents(),
  )
  await page.screenshot({ path: folder + '/failure.png' })
  throw e
} finally {
  await browser.close()
}
