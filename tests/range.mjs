import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
const folder = '.loop/evidence/' + (process.env.RUN || '014')
mkdirSync(folder, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.setDefaultTimeout(7000)
const btn = (name) => page.getByRole('button', { name, exact: true })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const jump = async (f) => {
  await btn('재생 위치').click()
  const input = page.getByRole('textbox', { name: '재생 위치' })
  await input.fill(String(f / 30))
  await input.press('Enter')
  await page.locator('canvas[data-frame="' + f + '"]').waitFor()
}
try {
  await page.goto('http://127.0.0.1:5180')
  await btn('프로젝트 메뉴').click()
  await btn('새 프로젝트').click()
  await page.locator('input[multiple]').setInputFiles('.loop/media/A.mp4')
  await page.locator('.V1 .clip').first().waitFor()
  await page.getByLabel('화면 비율').selectOption('9:16')
  await btn('화면 채우기').click()
  assert.equal(await page.getByRole('spinbutton', { name: '크기 값' }).inputValue(), '317')
  await btn('화면 맞춤').click()
  await page.getByLabel('화면 비율').selectOption('16:9')
  await jump(91)
  await page.keyboard.press('i')
  await jump(149)
  await page.keyboard.press('o')
  await btn('내보내기').click()
  await page.getByLabel('내보내기 범위').selectOption('region')
  await page.getByLabel('해상도', { exact: true }).selectOption('2160')
  await page.screenshot({ path: folder + '/range.png' })
  const dl = page.waitForEvent('download', { timeout: 28000 })
  await btn('MP4로 저장').click()
  const file = folder + '/range.mp4'
  await (await dl).saveAs(file)
  const ff = (...args) =>
    execFileSync('ffmpeg', ['-v', 'error', '-i', file, ...args, '-'], { maxBuffer: 8 * 1024 * 1024 })
  const info = JSON.parse(
    execFileSync('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'stream=codec_name,width,height,nb_frames,sample_rate,start_time,duration',
      '-of',
      'json',
      file,
    ]),
  )
  const v = info.streams[0]
  assert.equal(+v.nb_frames, 58)
  assert.equal(v.width, 3840)
  assert.equal(v.height, 2160)
  const pix = ff('-vf', 'scale=240:135:flags=area,format=gray', '-f', 'rawvideo')
  const ids = []
  for (let f = 0; f < 58; f++) {
    let code = 0
    for (let i = 0; i < 10; i++)
      if (pix[(135 * f + 10) * 240 + 10 + Math.round(i * 13.5)] > 128) code += 1 << i
    ids.push(code)
  }
  assert.deepEqual(
    ids,
    Array.from({ length: 58 }, (_, i) => i + 91),
  )
  const buffer = ff('-ar', '48000', '-af', 'pan=mono|c0=c0', '-f', 'f32le')
  const samples = new Float32Array(buffer.buffer, buffer.byteOffset, buffer.length / 4)
  const offsets = []
  for (const second of [0, 1]) {
    let weight = 0,
      n = 0
    for (let i = second * 48000; i < Math.min(samples.length, (second + 1) * 48000); i++) {
      weight += samples[i] ** 2 * i
      n += samples[i] ** 2
    }
    const deltaMs = (weight / n - (second * 48000 + 14 * 1600 + 1200)) / 48
    offsets.push(deltaMs)
    assert.ok(Math.abs(deltaMs) < 1)
  }
  writeFileSync(folder + '/range.json', JSON.stringify({ info, ids, offsets }, null, 2))
  assert.deepEqual(errors, [])
  console.log('PASS · 9:16 fill and fit, frames 91 to 148, UHD, audio click offsets (ms)', offsets)
} catch (e) {
  console.log(errors, await page.locator('[role=alert]').allTextContents())
  throw e
} finally {
  await browser.close()
}
