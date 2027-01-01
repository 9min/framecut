import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'

const concurrent = process.env.FRAMECUT_RENDER_CONCURRENT === '1'
const label = concurrent ? 'render-concurrent' : 'render-playback'
await project(label, async ({ page, click, btn, shot, jump, folder, total }) => {
  await total(20)
  await click('렌더 대기열')
  const prefer = page.getByRole('checkbox', { name: /미리보기 우선/ })
  assert.equal(await prefer.isChecked(), true)
  if (concurrent) await prefer.uncheck()
  await click('닫기')
  await jump(255)
  const start = Date.now()
  await click('내보내기')
  await page.getByLabel('해상도', { exact: true }).selectOption('1080')
  await page.getByLabel('출력 프레임 속도').selectOption('60')
  await click('대기열에 추가')
  const progress = page.locator('.queue-button b')
  await page.waitForFunction(() => Number(document.querySelector('.queue-button b')?.dataset.progress) > 0)
  await click('재생')
  const readProgress = () =>
    page.evaluate(() => Number(document.querySelector('.queue-button b')?.dataset.progress ?? 1))
  if (!concurrent) await page.locator('.queue-button b[data-held="true"]').waitFor()
  await page.waitForFunction(() => window.__fcStats().drawn > 10)
  const startAt = await readProgress()
  await page.waitForFunction(() => Number(document.querySelector('canvas[data-frame]').dataset.frame) >= 365)
  const endAt = await readProgress()
  const { drawn, missed, maxGap, underruns, starved } = await page.evaluate(() => window.__fcStats())
  assert.ok(drawn > 95)
  if (!concurrent) {
    assert.equal(await progress.getAttribute('data-held'), 'true')
    assert.equal(endAt, startAt)
  } else assert.ok(endAt > startAt)
  await click('일시 정지')
  await page.waitForFunction(
    (n) => Number(document.querySelector('.queue-button b')?.dataset.progress ?? 1) > n || n === 1,
    endAt,
  )
  await click('렌더 대기열')
  await shot()
  await btn('1번 저장').waitFor({ timeout: 60000 })
  const elapsedMs = Date.now() - start
  const d = page.waitForEvent('download')
  await click('1번 저장')
  const file = folder + '/' + label + '.mp4'
  await (await d).saveAs(file)
  const media = JSON.parse(
    execFileSync('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'stream=codec_name,nb_frames,r_frame_rate,width,height,duration',
      '-of',
      'json',
      file,
    ]),
  ).streams
  assert.equal(+media[0].nb_frames, 1200)
  assert.equal(media[0].r_frame_rate, '60/1')
  assert.equal(media[1].codec_name, 'aac')
  assert.ok(Math.abs(+media[1].duration - 20) < 0.05)
  const samples = execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-i',
      file,
      '-vf',
      'scale=240:135:flags=area,format=gray,crop=150:1:0:10',
      '-f',
      'rawvideo',
      '-',
    ],
    { maxBuffer: 500000 },
  )
  assert.equal(samples.length, 1200 * 150)
  for (let i = 0; i < 1200; i++) {
    let code = 0
    for (let k = 0; k < 10; k++) if (samples[i * 150 + 10 + Math.round(k * 13.5)] > 128) code += 1 << k
    const f = Math.floor(i / 2)
    assert.equal(code, f < 300 ? f : 512 + f - 300, 'frame ' + i)
  }
  return { concurrent, startAt, endAt, drawn, missed, maxGap, underruns, starved, elapsedMs, frames: 1200 }
})
