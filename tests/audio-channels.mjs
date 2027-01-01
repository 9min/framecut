import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { project } from './edit-kit.mjs'
const dir = '.loop/evidence/' + (process.env.RUN || 'local')
mkdirSync(dir, { recursive: true })
const file = dir + '/interview.mp4'
execFileSync('ffmpeg', [
  '-y',
  '-v',
  'error',
  '-i',
  '.loop/media/A.mp4',
  '-f',
  'lavfi',
  '-i',
  'aevalsrc=0.25*sin(2*PI*440*t)|0.055*sin(2*PI*880*t):c=stereo:s=48000:d=4',
  '-map',
  '0:v',
  '-map',
  '1:a',
  '-t',
  '4',
  '-c:v',
  'libx264',
  '-preset',
  'ultrafast',
  '-vf',
  'scale=640:360',
  '-c:a',
  'aac',
  '-b:a',
  '192k',
  file,
])
function inspect(path) {
  const data = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', path, '-ar', '48000', '-ac', '2', '-f', 'f32le', 'pipe:1'],
    { maxBuffer: 4000000 },
  )
  const pcm = new Float32Array(data.buffer, data.byteOffset, data.byteLength / 4)
  const signal = (channel, freq) => {
    let sin = 0,
      cos = 0
    for (let i = 24000; i < 72000; i++) {
      const a = (2 * Math.PI * i * freq) / 48000,
        n = pcm[i * 2 + channel]
      sin += n * Math.sin(a)
      cos += n * Math.cos(a)
    }
    return Math.hypot(cos, sin) / 24000
  }
  return [0, 1].map((ch) => [signal(ch, 440), signal(ch, 880)])
}
await project(
  'audio-channels',
  async ({ page, click, shot, render }) => {
    const display = page.locator('.V1 canvas.video-wave')
    await display.waitFor()
    const select = page.getByLabel('소스 오디오 채널')
    const coverage = async () =>
      display.evaluate((canvas) => {
        const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
        let n = 0
        for (let i = 3; i < data.length; i += 4) if (data[i]) n++
        return n
      })
    const full = await coverage()
    assert.equal(await select.inputValue(), 'stereo')
    await select.selectOption('right')
    const quiet = await coverage()
    assert.ok(full > quiet * 2, JSON.stringify({ full, quiet }))
    await select.scrollIntoViewIfNeeded()
    await shot()
    await click('실행 취소')
    assert.equal(await select.inputValue(), 'stereo')
    await click('다시 실행')
    await page.locator('.saved[title="저장됨"]').waitFor()
    await page.reload()
    await display.waitFor()
    await page.locator('.V1 .clip').click()
    assert.equal(await select.inputValue(), 'right')
    await click('오디오 분리')
    await page.locator('.A1 .clip').click()
    assert.equal(await select.inputValue(), 'right')
    await click('내보내기')
    await click('WAV 오디오')
    const dl = page.waitForEvent('download', { timeout: 20000 })
    await click('WAV로 저장')
    const wav = dir + '/audio-channels.wav'
    await (await dl).saveAs(wav)
    await page.locator('dialog').waitFor({ state: 'hidden' })
    const right = inspect(wav)
    assert.deepEqual(right[0], right[1])
    assert.ok(right[0][0] < 0.0001 && Math.abs(right[0][1] - 0.055) < 0.002, JSON.stringify(right))
    await click('편집 명령')
    await page.getByLabel('편집 지시').fill('오디오 채널 좌우 교환')
    await click('변경 미리보기')
    await click('한 번에 적용')
    await click('명령 닫기')
    assert.equal(await select.inputValue(), 'swap')
    const { output, codes } = await render()
    const swapped = inspect(output)
    assert.ok(
      swapped[0][0] < 0.001 &&
        swapped[1][1] < 0.001 &&
        Math.abs(swapped[0][1] - 0.055) < 0.004 &&
        Math.abs(swapped[1][0] - 0.25) < 0.015,
      JSON.stringify(swapped),
    )
    assert.equal(codes.length, 120)
    return { full, quiet, right, swapped }
  },
  [file],
)
