import { chromium } from 'playwright'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const out = '.loop/evidence/' + (process.env.RUN || 'local')
mkdirSync(out, { recursive: true })
const b = await chromium.launch({ channel: 'chrome' })
const page = await b.newPage({ viewport: { width: 1600, height: 1000 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(8000)
const btn = (name) => page.getByRole('button', { name, exact: true })
const click = (name) => btn(name).click()
const shot = async (name) => {
  await page.mouse.move(5, 5)
  await page.screenshot({ path: out + '/studio-' + name + '.png' })
}
const frame = (n) => page.locator('.stage canvas[data-frame="' + n + '"]').waitFor()
const saved = () => page.locator('.saved[title="저장됨"]').waitFor()
const entry = page.locator('.V1 .clip[data-sequence]')
async function jump(n) {
  await click('재생 위치')
  const input = page.getByLabel('재생 위치', { exact: true })
  await input.fill(String(n / 30))
  await input.press('Enter')
  await frame(n)
}
const pixels = () =>
  page.locator('.stage canvas').evaluate((el) => {
    // Average every source pixel, matching FFmpeg's area resampling. Browsers
    // may use bilinear sampling even with imageSmoothingQuality set to high.
    const w = el.width,
      h = el.height
    if (w % 64 || h % 36) throw Error('격자에 맞는 미리보기 크기가 필요합니다.')
    const rgba = el.getContext('2d').getImageData(0, 0, w, h).data
    const sum = new Uint32Array(64 * 36 * 3)
    const dx = w / 64,
      dy = h / 36
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const j = 3 * (Math.floor(y / dy) * 64 + Math.floor(x / dx)),
          k = (y * w + x) * 4
        sum[j] += rgba[k]
        sum[j + 1] += rgba[k + 1]
        sum[j + 2] += rgba[k + 2]
      }
    return Array.from(sum, (v) => v / (dx * dy))
  })
const distance = (a, b) => a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length
try {
  await page.goto('http://127.0.0.1:5180')
  await frame(54)
  await click('프로젝트 메뉴')
  await click('멀티캠 실습 열기')
  await entry.waitFor()
  await saved()
  await click('실행 취소')
  await entry.waitFor({ state: 'detached' })
  await click('편집 명령')
  await page.getByLabel('편집 지시').fill('멀티캠 실습 열기')
  await click('변경 미리보기')
  await click('화면 조작 실행')
  await entry.waitFor()
  await saved()
  await frame(54)
  assert.equal(await page.locator('.T2 .clip.muted').count(), 2)
  await jump(77)
  const original = await pixels()
  await entry.dblclick()
  await btn('상위 시퀀스로').waitFor()
  const views = page.locator('.V1 .clip')
  assert.equal(await views.count(), 4)
  await views.nth(1).click()
  await page.keyboard.press('Shift+m')
  await page.getByLabel('멀티캠 위치').fill('69')
  await page.locator('.cam-grid canvas[data-frame="69"]').waitFor()
  assert.ok(await btn('2번 자동 싱크').isDisabled())
  await click('4번 카메라')
  await page.locator('canvas[data-camera="4"]').waitFor()
  await shot('cameras')
  await click('타임라인에 적용')
  assert.equal(await views.count(), 5)
  await click('상위 시퀀스로')
  await entry.waitFor()
  await jump(77)
  const updated = await pixels()
  assert.ok(distance(original, updated) > 12, '선택한 카메라가 바뀌지 않았습니다.')
  await click('클립 조정 레이어')
  await click('흑백')
  await jump(72)
  const blend = await pixels()
  assert.ok(blend.some((v, i) => i % 3 === 0 && Math.abs(v - blend[i + 1]) >= 3))
  const opacity = page.getByLabel('불투명도 값', { exact: true })
  assert.equal(await opacity.inputValue(), '75')
  await opacity.fill('100')
  await opacity.press('Enter')
  await jump(73)
  const gray = await pixels()
  assert.ok(gray.every((v, i) => i % 3 !== 0 || Math.abs(v - gray[i + 1]) < 3))
  await click('실행 취소')
  await click('실행 취소')
  await jump(77)
  assert.ok(distance(updated, await pixels()) < 1)
  await click('텍스트')
  await page.getByLabel('편집·저장할 자막 트랙').selectOption('T2')
  await click('T2 자막만 표시')
  await jump(271)
  await saved()
  await entry.click()
  await page.locator('output').waitFor({ state: 'hidden' })
  await shot('edit')
  await click('프로젝트 메뉴')
  const dl = page.waitForEvent('download', { timeout: 60000 })
  await click('원본 포함 백업')
  const path = out + '/Studio.framecut'
  await (await dl).saveAs(path)
  await click('프로젝트 메뉴')
  await click('새 프로젝트')
  await entry.waitFor({ state: 'detached' })
  await page.getByTestId('archive').setInputFiles(path)
  await entry.waitFor()
  await saved()
  await page.reload()
  await entry.waitFor()
  await frame(0)
  assert.equal(await page.locator('.T1 .clip.muted').count(), 2)
  assert.equal(await page.locator('.T2 .clip:not(.muted)').count(), 2)
  const frames = [0, 44, 45, 68, 69, 77, 89, 90, 134, 135, 173, 174, 271, 631, 872]
  const reference = []
  for (const f of frames) {
    await jump(f)
    reference.push(await pixels())
  }
  assert.ok(distance(updated, reference[5]) < 1)
  await click('내보내기')
  const movie = page.waitForEvent('download', { timeout: 90000 })
  await click('MP4로 저장')
  const file = out + '/Studio.mp4'
  await (await movie).saveAs(file)
  const streams = JSON.parse(
    execFileSync('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'stream=codec_name,nb_frames,width,height,duration',
      '-of',
      'json',
      file,
    ]),
  ).streams
  const video = streams.find((s) => s.codec_name === 'h264')
  assert.deepEqual([video.width, video.height, Number(video.nb_frames)], [1920, 1080, 900])
  assert.ok(Math.abs(Number(streams.find((s) => s.codec_name === 'aac').duration) - 30) < 0.05)
  const rgb = execFileSync('ffmpeg', [
    '-v',
    'error',
    '-i',
    file,
    '-vf',
    "select='" + frames.map((n) => 'eq(n,' + n + ')').join('+') + "',scale=64:36:flags=area,format=rgb24",
    '-fps_mode',
    'passthrough',
    '-f',
    'rawvideo',
    'pipe:1',
  ])
  const size = 64 * 36 * 3
  assert.equal(rgb.length, frames.length * size)
  const diffs = reference.map((a, i) =>
    Number(distance(a, rgb.subarray(i * size, (i + 1) * size)).toFixed(2)),
  )
  const decode = (path) => {
    const raw = execFileSync(
      'ffmpeg',
      ['-v', 'error', '-i', path, '-vn', '-ac', '1', '-ar', '48000', '-f', 'f32le', 'pipe:1'],
      { maxBuffer: 8 * 1024 * 1024 },
    )
    return new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4)
  }
  const song = decode('public/demo/Altitude.m4a')
  const mix = decode(file)
  const music = [1, 6, 13, 26].map((t) => {
    let xx = 0,
      yy = 0,
      xy = 0
    for (let i = t * 48000; i < (t + 1) * 48000; i++) {
      xx += song[i] ** 2
      yy += mix[i] ** 2
      xy += song[i] * mix[i]
    }
    return { t, correlation: xy / Math.sqrt(xx * yy), db: 10 * Math.log10(yy / xx) }
  })
  assert.ok(music.every((r) => r.correlation > 0.97 && Math.abs(r.db + 3) < 0.25))
  const result = { frames, diffs, streams, music, errors }
  console.log(result)
  writeFileSync(out + '/studio.json', JSON.stringify(result, null, 2))
  assert.ok(Math.max(...diffs) < 8, '실제 출력과 편집 화면의 차이를 확인하세요.')
  assert.deepEqual(errors, [])
} catch (e) {
  console.error(errors, await page.locator('output').allTextContents())
  await shot('fail')
  throw e
} finally {
  await b.close()
}
