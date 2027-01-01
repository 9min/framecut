import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
const folder = '.loop/evidence/' + (process.env.RUN || '012')
mkdirSync(folder, { recursive: true })
const media = '.loop/media/long-gop.mp4'
if (!existsSync(media))
  execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=3840x2160:rate=30:duration=6',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=700:sample_rate=48000:duration=6',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-threads',
    '6',
    '-crf',
    '24',
    '-g',
    '120',
    '-sc_threshold',
    '0',
    '-c:a',
    'aac',
    '-movflags',
    '+faststart',
    media,
  ])
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const btn = (name) => page.getByRole('button', { name, exact: true })
page.setDefaultTimeout(16000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
async function measure() {
  await page.keyboard.press('Home')
  await page.waitForFunction(() => document.querySelector('canvas').dataset.frame === '0')
  const samples = await page.evaluate(async () => {
    const canvas = document.querySelector('canvas')
    let seed = 27182,
      prior = 0
    const times = []
    for (let i = 0; i < 25; i++) {
      seed = (seed * 16807) % 2147483647
      let f = Math.floor((seed / 2147483647) * 180)
      if (f === prior) f = (f + 1) % 180
      document.querySelector('button[aria-label="재생 위치"]').click()
      await new Promise((r) => requestAnimationFrame(r))
      const input = document.querySelector('input[aria-label="재생 위치"]')
      const when = performance.now()
      input.value = String(f / 30)
      input.blur()
      while (Number(canvas.dataset.frame) !== f) {
        if (performance.now() - when > 6000)
          throw Error('seek failed at ' + f + ' got ' + canvas.dataset.frame)
        await new Promise((r) => requestAnimationFrame(r))
      }
      times.push(performance.now() - when)
      prior = f
    }
    return times
  })
  const sorted = samples.toSorted((a, b) => a - b)
  return { p50: sorted[12], p95: sorted[23], samples }
}
async function render(name) {
  await btn('내보내기').click()
  const dl = page.waitForEvent('download', { timeout: 45000 })
  await btn('MP4로 저장').click()
  const f = folder + '/' + name + '.mp4'
  await (await dl).saveAs(f)
  const probe = JSON.parse(
    execFileSync('ffprobe', [
      '-loglevel',
      'error',
      '-show_entries',
      'stream=width,height,nb_frames,codec_name',
      '-of',
      'json',
      f,
    ]),
  )
  const v = probe.streams.find((x) => x.codec_name === 'h264')
  assert.ok(
    v.width === 1920 &&
      v.height === 1080 &&
      +v.nb_frames === 180 &&
      probe.streams.some((x) => x.codec_name === 'aac'),
  )
  return execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-i',
    f,
    '-map',
    '0:v',
    '-map',
    '0:a',
    '-f',
    'md5',
    '-',
  ])
    .toString()
    .trim()
}
try {
  await page.goto('http://127.0.0.1:' + (process.env.FRAMECUT_RECHECK === '1' ? 5194 : 5180))
  await btn('프로젝트 메뉴').click()
  await btn('새 프로젝트').click()
  await page.locator('input[multiple]').setInputFiles(media)
  await page.locator('.V1 .clip').first().waitFor()
  await page.locator('.saved[title="저장됨"]').waitFor()
  await page.reload()
  await page.waitForSelector('canvas[data-frame]')
  const result = {
    cpu: cpus()[0].model,
    browser: browser.version(),
    source: '4K30 6s testsrc2 120-frame GOP, 720p canvas',
    before: await measure(),
  }
  console.log('Original', result.before.p50, result.before.p95)
  writeFileSync(folder + '/baseline.json', JSON.stringify(result, null, 2))
  if (!process.argv.includes('--baseline')) {
    await btn('long-gop.mp4 미리보기').click()
    await btn('프록시 만들기').click()
    await btn('생성 취소').click()
    await btn('프록시 만들기').click()
    const start = performance.now()
    await btn('프록시 삭제').waitFor({ timeout: 30000 })
    result.generate = performance.now() - start
    await btn('닫기').click()
    await page.reload()
    await page.waitForSelector('canvas[data-frame]')
    await btn('프록시 사용 중').waitFor()
    result.after = await measure()
    console.log('Proxy', result.after.p50, result.after.p95)
    await page.screenshot({ path: folder + '/proxy.png' })
    result.exportWithProxy = await render('proxy-enabled')
    await btn('프록시 사용 중').click()
    await btn('원본 사용 중').waitFor()
    result.exportWithoutProxy = await render('proxy-disabled')
    await btn('long-gop.mp4 미리보기').click()
    await btn('프록시 삭제').click()
    await btn('프록시 만들기').waitFor()
    await btn('닫기').click()
    await page.reload()
    await page.waitForSelector('canvas[data-frame]')
    assert.equal(await btn('프록시 사용 중').count(), 0)
    writeFileSync(folder + '/proxy.json', JSON.stringify(result, null, 2))
    assert.deepEqual(errors, [])
    assert.equal(result.exportWithProxy, result.exportWithoutProxy)
    assert.ok(result.before.p95 > result.after.p95)
    console.log(
      'PASS · proxy independent of original audio and video export, duration, cancel, restore, remove',
    )
  }
} catch (e) {
  console.error(errors, await page.locator('output').allTextContents())
  throw e
} finally {
  await browser.close()
}
