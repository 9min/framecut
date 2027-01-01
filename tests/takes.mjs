import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
const folder = '.loop/evidence/' + (process.env.RUN ? process.env.RUN + '/takes' : '007')
mkdirSync(folder, { recursive: true })
const b = await chromium.launch({ channel: 'chrome' }),
  page = await b.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(9000)
const btn = (name) => page.getByRole('button', { name, exact: true })
async function jump(f) {
  await btn('재생 위치').click()
  const field = page.getByRole('textbox', { name: '재생 위치' })
  await field.fill(String(f / 30))
  await field.press('Enter')
  await page.locator('canvas[data-frame="' + f + '"]').waitFor()
}
async function color(f) {
  await jump(f)
  return page.locator('.stage canvas').evaluate((c) => {
    const data = c.getContext('2d').getImageData(500, 200, 1, 1).data
    return data[0] > data[1] ? 'B' : 'A'
  })
}
try {
  await page.goto('http://127.0.0.1:5180')
  await btn('프로젝트 메뉴').click()
  await btn('새 프로젝트').click()
  await page.locator('input[multiple]').setInputFiles(['.loop/media/A.mp4', '.loop/media/B.mp4'])
  await page.locator('.V1 .clip').nth(1).waitFor()
  await jump(90)
  await page.keyboard.press('i')
  await jump(150)
  await page.keyboard.press('o')
  await btn('B.mp4 미리보기').click()
  await btn('선택 구간과 A/B 비교').click()
  await page.locator('dialog canvas[data-frame="90"]').waitFor()
  await btn('A · 원본').click()
  await page.waitForTimeout(180)
  await btn('B · B.mp4').click()
  await page.waitForTimeout(180)
  await page.screenshot({ path: folder + '/comparison.png' })
  await btn('비교 재생').click()
  await page.waitForTimeout(550)
  await btn('비교 정지').click()
  await btn('B 테이크 적용').click()
  assert.equal(await page.locator('.V1 .clip').count(), 4)
  await page.locator('.saved[title="저장됨"]').waitFor()
  await page.reload()
  for (const [f, expected] of [
    [89, 'A'],
    [90, 'B'],
    [149, 'B'],
    [150, 'A'],
  ])
    assert.equal(await color(f), expected)
  await btn('내보내기').click()
  const dl = page.waitForEvent('download', { timeout: 35000 })
  await btn('MP4로 저장').click()
  const out = folder + '/take.mp4'
  await (await dl).saveAs(out)
  const pcm = execFileSync('ffmpeg', [
    '-v',
    'error',
    '-ss',
    '3.5',
    '-t',
    '0.05',
    '-i',
    out,
    '-af',
    'pan=mono|c0=c0',
    '-ar',
    '48000',
    '-f',
    'f32le',
    '-',
  ])
  const arr = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.length / 4)
  const strength = (hz) =>
    Math.hypot(
      ...[Math.sin, Math.cos].map((fn) =>
        arr.reduce((sum, x, i) => sum + x * fn((2 * Math.PI * hz * i) / 48000), 0),
      ),
    )
  const ratio = strength(700) / strength(1100)
  assert.ok(ratio > 50)
  assert.deepEqual(errors, [])
  writeFileSync(
    folder + '/verify.json',
    JSON.stringify({ originalToReplacementAudioRatio: ratio, range: [90, 150], errors }),
  )
  console.log('PASS A/B · original audio preserved ·', ratio)
} finally {
  await b.close()
}
