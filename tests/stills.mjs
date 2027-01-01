import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { createCanvas } from '@napi-rs/canvas'
import { mkdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
const folder = '.loop/evidence/' + (process.env.RUN || '016')
mkdirSync(folder, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const btn = (name) => page.getByRole('button', { name, exact: true })
page.setDefaultTimeout(8000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
try {
  const canvas = createCanvas(640, 360)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#ff4343'
  ctx.fillRect(32, 120, 96, 90)
  const png = canvas.toBuffer('image/png')
  await page.goto('http://127.0.0.1:5180')
  await btn('프로젝트 메뉴').click()
  await btn('새 프로젝트').click()
  await page.locator('input[multiple]').setInputFiles('.loop/media/A.mp4')
  await page.locator('.V1 .clip').first().waitFor()
  await page
    .locator('input[multiple]')
    .setInputFiles({ name: '투명 로고.png', mimeType: 'image/png', buffer: png })
  await page.locator('.V1 .clip').nth(1).waitFor()
  await btn('삭제 (Delete)').click()
  await page.keyboard.press('Home')
  await btn('투명 로고.png 미리보기').click()
  await btn('V2에 겹쳐 놓기').click()
  await page.locator('.V2 .clip').waitFor()
  const length = page.getByRole('spinbutton', { name: '길이 초' })
  await length.fill('7')
  await length.press('Enter')
  await page.locator('.saved[title="저장됨"]').waitFor()
  await page.reload()
  await page.waitForSelector('canvas[data-frame="0"]')
  assert.equal(await length.inputValue(), '7')
  await page.screenshot({ path: folder + '/overlay.png' })
  const preview = await page
    .locator('.stage canvas')
    .evaluate((c) => [160, 300].map((x) => Array.from(c.getContext('2d').getImageData(x, 300, 1, 1).data)))
  assert.ok(preview[0][0] > 235 && preview[1][0] < 30)
  await btn('내보내기').click()
  const dl = page.waitForEvent('download', { timeout: 30000 })
  await btn('MP4로 저장').click()
  const file = folder + '/overlay.mp4'
  await (await dl).saveAs(file)
  const data = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', file, '-an', '-vf', 'scale=80:45:flags=area,format=rgb24', '-f', 'rawvideo', '-'],
    { maxBuffer: 5 * 1024 * 1024 },
  )
  for (let f = 0; f < 300; f++) {
    const index = (f * 80 * 45 + 20 * 80) * 3
    const red = data[index + 10 * 3],
      through = data[index + 20 * 3]
    assert.ok(f < 210 ? red > 230 : red < 30, 'overlay ' + f)
    assert.ok(through < 30, 'background ' + f)
  }
  assert.deepEqual(errors, [])
  writeFileSync(folder + '/overlay.json', JSON.stringify({ preview, output: 300, composited: 210, errors }))
  console.log('PASS · transparent PNG, V2, 7s, 300 composite frames')
} catch (e) {
  console.log(errors, await page.locator('output').allTextContents())
  throw e
} finally {
  await browser.close()
}
