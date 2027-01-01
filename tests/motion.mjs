import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
const folder = '.loop/evidence/' + (process.env.RUN || '013')
mkdirSync(folder, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const btn = (name) => page.getByRole('button', { name, exact: true })
page.setDefaultTimeout(6000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const jump = async (sec) => {
  await btn('재생 위치').click()
  const input = page.getByRole('textbox', { name: '재생 위치' })
  await input.fill(String(sec))
  await input.press('Enter')
  await page.locator('canvas[data-frame="' + sec * 30 + '"]').waitFor()
}
try {
  await page.goto('http://127.0.0.1:5180')
  await btn('프로젝트 메뉴').click()
  await btn('새 프로젝트').click()
  await page.locator('input[multiple]').setInputFiles('.loop/media/A.mp4')
  await btn('키프레임 추가').click()
  await page.getByLabel('모션 보간').selectOption('linear')
  await jump(4)
  const box = page.getByRole('spinbutton', { name: '불투명도 값' })
  await box.fill('20')
  await box.press('Enter')
  await btn('현재 키프레임 삭제').waitFor()
  await btn('이전 키프레임').click()
  await page.locator('canvas[data-frame="0"]').waitFor()
  assert.equal(await box.inputValue(), '100')
  await jump(2)
  assert.equal(await box.inputValue(), '60')
  await page.screenshot({ path: folder + '/motion.png' })
  const result = { preview: [], rendered: [] }
  for (const sec of [0, 1, 2, 3, 4]) {
    await jump(sec)
    result.preview.push(
      await page.evaluate(
        () => document.querySelector('canvas').getContext('2d').getImageData(128, 360, 1, 1).data[1],
      ),
    )
  }
  await jump(1.5)
  await btn('분할 (S)').click()
  await page.locator('.saved[title="저장됨"]').waitFor()
  await page.reload()
  await page.locator('canvas[data-frame]').waitFor()
  await btn('내보내기').click()
  const dl = page.waitForEvent('download', { timeout: 35000 })
  await btn('MP4로 저장').click()
  const file = folder + '/motion.mp4'
  await (await dl).saveAs(file)
  const decoded = execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-i',
    file,
    '-vf',
    'crop=2:2:192:540,format=rgb24',
    '-an',
    '-pix_fmt',
    'rgb24',
    '-f',
    'rawvideo',
    '-',
  ])
  for (const frame of [0, 30, 60, 90, 120]) result.rendered.push(decoded[frame * 12 + 1])
  console.log(result)
  writeFileSync(folder + '/motion.json', JSON.stringify(result))
  const source = execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-i',
    '.loop/media/A.mp4',
    '-frames:v',
    '1',
    '-vf',
    'crop=2:2:192:540,format=rgb24',
    '-an',
    '-pix_fmt',
    'rgb24',
    '-f',
    'rawvideo',
    '-',
  ])[1]
  assert.ok(Math.abs(source - 101) <= 3)
  const expect = [1, 0.8, 0.6, 0.4, 0.2].map((k) => source * k)
  for (const values of Object.values(result))
    values.forEach((v, i) => assert.ok(Math.abs(v - expect[i]) <= 5))
  assert.deepEqual(errors, [])
  console.log('PASS · motion, preview, persistence across split and reload, decoded render')
} catch (e) {
  await page.screenshot({ path: folder + '/motion-fail.png' })
  console.error(errors)
  throw e
} finally {
  await browser.close()
}
