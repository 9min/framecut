import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
const folder = '.loop/evidence/' + (process.env.RUN || '015')
mkdirSync(folder, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const btn = (name) => page.getByRole('button', { name, exact: true })
page.setDefaultTimeout(7000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
try {
  await page.goto('http://127.0.0.1:5180')
  await btn('프로젝트 메뉴').click()
  await btn('새 프로젝트').click()
  await page.locator('input[multiple]').setInputFiles('.loop/media/A.mp4')
  await page.locator('.V1 canvas.video-wave').waitFor()
  const field = page.getByRole('spinbutton', { name: '페이드 인 초' })
  await field.fill('2')
  await field.press('Enter')
  await btn('편집 명령').click()
  await page.getByLabel('편집 지시').fill('페이드 아웃 2초')
  await btn('변경 미리보기').click()
  await btn('한 번에 적용').click()
  await btn('명령 닫기').click()
  await btn('재생 위치').click()
  const input = page.getByRole('textbox', { name: '재생 위치' })
  await input.fill('1')
  await input.press('Enter')
  await btn('분할 (S)').click()
  await page.locator('.saved[title="저장됨"]').waitFor()
  await page.reload()
  await page.locator('.V1 canvas.video-wave').nth(1).waitFor()
  await page.screenshot({ path: folder + '/wave.png' })
  await btn('내보내기').click()
  const dl = page.waitForEvent('download', { timeout: 32000 })
  await btn('MP4로 저장').click()
  const file = folder + '/fade.mp4'
  await (await dl).saveAs(file)
  const energies = (f) => {
    const data = execFileSync(
      'ffmpeg',
      ['-v', 'error', '-i', f, '-ar', '48000', '-af', 'pan=mono|c0=c0', '-f', 'f32le', '-'],
      { maxBuffer: 4 * 1024 * 1024 },
    )
    const samples = new Float32Array(data.buffer, data.byteOffset, data.length / 4)
    return Array.from({ length: 10 }, (_, i) =>
      samples.subarray(i * 48000, (i + 1) * 48000).reduce((s, x) => s + x * x, 0),
    )
  }
  const source = energies('.loop/media/A.mp4')
  const actual = energies(file).map((n, i) => Math.sqrt(n / source[i]))
  const expected = Array.from({ length: 10 }, (_, i) => Math.min(1, (i + 0.525) / 2, (10 - i - 0.525) / 2))
  console.log(actual.map((x) => x.toFixed(4)))
  writeFileSync(folder + '/fade.json', JSON.stringify({ expected, actual, errors }, null, 2))
  actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) < 0.01))
  assert.deepEqual(errors, [])
  console.log('PASS · embedded audio waveform, 2s fades, split, restored AAC')
} finally {
  await browser.close()
}
