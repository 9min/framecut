import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { unzipSync } from 'fflate'
import { project } from './edit-kit.mjs'

function frames(file) {
  const pix = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', file, '-vf', 'scale=240:135:flags=area,format=gray', '-f', 'rawvideo', '-'],
    { maxBuffer: 24 * 1024 * 1024 },
  )
  return Array.from({ length: pix.length / 240 / 135 }, (_, f) => {
    let n = 0
    for (let k = 0; k < 10; k++) if (pix[(f * 135 + 10) * 240 + 10 + Math.round(k * 13.5)] > 128) n += 1 << k
    return n
  })
}

await project('queue', async ({ page, key, btn, click, jump, total, shot, folder }) => {
  let downloads = 0
  page.on('download', () => downloads++)
  const queue = page.getByRole('dialog', { name: '렌더 대기열' })
  const add = async () => {
    await click('대기열에 추가')
    await page.locator('dialog').waitFor({ state: 'hidden' })
  }
  await total(20)
  await key('Shift+e')
  await click('대기열 정지')
  await click('닫기')
  await jump(210)
  await key('i')
  await jump(390)
  await key('o')
  await key('e')
  await page.getByLabel('해상도', { exact: true }).selectOption('720')
  await page.getByLabel('내보내기 범위').selectOption('region')
  await page.getByLabel('출력 프레임 속도').selectOption('60')
  await page.getByLabel('출력 후 음량 검수').check()
  await shot('-setup')
  await add()
  await click('내보내기')
  await click('WAV 오디오')
  await page.getByLabel('내보내기 범위').selectOption('region')
  await add()
  await click('내보내기')
  await click('PNG 현재 프레임')
  await add()
  await click('렌더 대기열')
  await click('3번 앞으로')
  const order = () =>
    page
      .locator('.queue-list li')
      .evaluateAll((nodes) => nodes.map((x) => x.getAttribute('aria-label').split('번')[0]))
  assert.deepEqual(await order(), ['1', '3', '2'])
  await click('3번 취소')
  await click('3번 다시 시도')
  assert.deepEqual(await order(), ['1', '2', '3'])
  await shot('-waiting')
  await click('대기열 재개')
  await click('현재 작업 후 정지')
  await click('닫기')
  await click('클립 B.mp4')
  await key('Delete')
  await total(10)
  const editedWhileRendering = (await page.locator('.queue-button b').count()) > 0
  await click('렌더 대기열')
  await btn('1번 저장').waitFor({ timeout: 30000 })
  assert.equal(await page.locator('.queue-list [data-status=waiting]').count(), 2)
  await click('대기열 재개')
  await btn('3번 저장').waitFor({ timeout: 20000 })
  assert.equal(downloads, 0)
  await shot()
  const save = async (id, ext) => {
    const d = page.waitForEvent('download')
    await click(id + '번 저장')
    const file = folder + '/queue-result.' + ext
    const output = await d
    assert.ok(output.suggestedFilename().endsWith('.' + ext))
    await output.saveAs(file)
    return file
  }
  const movie = await save(1, 'mp4')
  const stream = JSON.parse(
    execFileSync('ffprobe', [
      '-loglevel',
      'error',
      '-show_entries',
      'stream=codec_name,width,height,r_frame_rate,nb_frames',
      '-of',
      'json',
      movie,
    ]),
  ).streams
  assert.deepEqual(
    stream.map((s) => s.codec_name),
    ['h264', 'aac'],
  )
  assert.equal(stream[0].width, 1280)
  assert.equal(stream[0].r_frame_rate, '60/1')
  const codes = frames(movie)
  assert.deepEqual(
    codes,
    Array.from({ length: 360 }, (_, n) => (n < 180 ? 210 + Math.floor(n / 2) : 512 + Math.floor(n / 2) - 90)),
  )
  assert.deepEqual(frames(await save(3, 'png')), [602])
  const wav = readFileSync(await save(2, 'wav'))
  assert.equal(wav.readUInt32LE(24), 48000)
  assert.equal(wav.length, 44 + 180 * 9600)
  await click('1번 음량 검수')
  await page.locator('[data-output="peak"]').waitFor({ timeout: 20000 })
  await click('편집기로 돌아가기')
  await key('t')
  await page.locator('.T1 .clip').first().waitFor()
  await click('내보내기')
  await page.getByLabel('영상의 자막').selectOption('batch')
  await page.getByLabel('현재 자막 제외 · MP4').check()
  await add()
  await click('렌더 대기열')
  await btn('4번 저장').waitFor({ timeout: 40000 })
  await page.setViewportSize({ width: 390, height: 540 })
  await shot('-narrow')
  assert.ok(
    await queue.evaluate(
      (el) => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1,
    ),
  )
  const archive = Object.keys(unzipSync(readFileSync(await save(4, 'zip'))))
  assert.equal(archive.filter((n) => n.endsWith('.mp4')).length, 2)
  await click('4번 삭제')
  await click('유지')
  await click('4번 삭제')
  await click('지우기')
  assert.equal(await btn('4번 저장').count(), 0)
  await click('닫기')
  assert.equal(downloads, 4)
  return {
    editedWhileRendering,
    mp4: codes.length,
    wavFrames: (wav.length - 44) / 9600,
    png: 602,
    archive,
    downloads,
  }
})
