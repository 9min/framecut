import { chromium } from 'playwright'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const folder = '.loop/evidence/' + (process.env.RUN || '018')
mkdirSync(folder, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const btn = (name) => page.getByRole('button', { name, exact: true })
page.setDefaultTimeout(8000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
async function render(name, width, height) {
  await btn('내보내기').click()
  const dl = page.waitForEvent('download', { timeout: 80000 })
  await btn('MP4로 저장').click()
  const file = folder + '/' + name + '.mp4'
  await (await dl).saveAs(file)
  const info = JSON.parse(
    execFileSync('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'stream=codec_name,width,height,nb_frames,duration,sample_rate',
      '-of',
      'json',
      file,
    ]),
  )
  const [v, a] = info.streams
  assert.equal(v.width, width)
  assert.equal(v.height, height)
  assert.equal(+v.nb_frames, 900)
  assert.equal(+v.duration, 30)
  assert.equal(a.codec_name, 'aac')
  assert.equal(+a.sample_rate, 48000)
  execFileSync('ffmpeg', ['-loglevel', 'error', '-xerror', '-i', file, '-f', 'null', '-'])
  writeFileSync(folder + '/' + name + '.json', JSON.stringify(info, null, 2))
  console.log('PASS ·', file, width, height, '900 video frames + audio')
}
try {
  await page.goto('http://127.0.0.1:5180')
  await page.waitForSelector('canvas[data-frame]')
  await btn('프로젝트 메뉴').click()
  await btn('세로 버전 비교').click()
  await page.locator('dialog canvas[data-frame]').waitFor()
  await btn('도입부 반복 재생').click()
  await page.waitForTimeout(570)
  await btn('도입부 정지').click()
  await btn('도입부 B').click()
  await page.waitForTimeout(180)
  await btn('도입부 C').click()
  await page.waitForTimeout(210)
  await page.screenshot({ path: folder + '/variants.png' })
  await btn('선택한 버전 저장').click()
  await page.getByText('알프스 여행 필름 · 세로 C', { exact: true }).waitFor()
  await page.locator('.saved[title="저장됨"]').waitFor()
  await page.reload()
  await page.waitForSelector('canvas[data-frame]')
  assert.equal(await page.getByLabel('화면 비율').inputValue(), '9:16')
  const first = page.locator('.V1 .clip').first()
  assert.equal(await first.getAttribute('title'), 'Glacier Creek.mp4')
  assert.equal(await page.locator('.V1 .clip').count(), 7)
  await page.screenshot({ path: folder + '/portrait.png' })
  await render('portrait', 1080, 1920)
  await btn('프로젝트 메뉴').click()
  await page.locator('dialog button').filter({ hasText: '00:00:30:00' }).click()
  await page.waitForFunction(() => document.querySelector('[aria-label="화면 비율"]').value === '16:9')
  assert.equal(await first.getAttribute('title'), 'Dolomites.mp4')
  assert.equal(await page.locator('.V1 .clip').count(), 6)
  await render('showcase', 1920, 1080)
  assert.deepEqual(errors, [])
  console.log('PASS · three portrait versions, restored original project')
} catch (e) {
  console.error(errors, await page.locator('output,[role=alert]').allTextContents())
  await page.screenshot({ path: folder + '/showcase-failure.png' })
  throw e
} finally {
  await browser.close()
}
