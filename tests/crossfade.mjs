import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { project } from './edit-kit.mjs'
const dir = '.loop/evidence/' + (process.env.RUN || 'local')
mkdirSync(dir, { recursive: true })
const left = dir + '/left.mp4',
  right = dir + '/right.wav'
const ff = (...args) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...args], { maxBuffer: 4000000 })
ff(
  '-i',
  '.loop/media/A.mp4',
  '-f',
  'lavfi',
  '-i',
  'aevalsrc=0.125*sin(2*PI*400*t)|0:c=stereo:s=48000:d=4',
  '-map',
  '0:v',
  '-map',
  '1:a',
  '-t',
  '4',
  '-c:v',
  'copy',
  '-c:a',
  'aac',
  '-b:a',
  '192k',
  left,
)
ff('-f', 'lavfi', '-i', 'aevalsrc=0|0.125*sin(2*PI*600*t):c=stereo:s=48000:d=4', right)
function measure(file) {
  const bytes = ff('-i', file, '-ar', '48000', '-ac', '2', '-f', 'f32le', 'pipe:1')
  const audio = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4)
  const level = (time, ch) => {
    let sum = 0
    for (let i = -480; i < 480; i++) sum += audio[2 * (Math.round(time * 48000) + i) + ch] ** 2
    return Math.sqrt(sum / 960)
  }
  const before = level(1, 0),
    after = level(5, 1)
  assert.ok(before > 0.08 && before < 0.1 && after > 0.08 && after < 0.1, JSON.stringify([before, after]))
  const points = Array.from({ length: 7 }, (_, i) => {
    const t = (i + 1) / 8
    const x = level(2 + t * 2, 0) / before,
      y = level(2 + t * 2, 1) / after
    const gainError = Math.max(
      Math.abs(x - Math.cos((t * Math.PI) / 2)),
      Math.abs(y - Math.sin((t * Math.PI) / 2)),
    )
    const powerError = Math.abs(x * x + y * y - 1)
    return { x, y, gainError, powerError }
  })
  const gain = Math.max(...points.map((p) => p.gainError)),
    power = Math.max(...points.map((p) => p.powerError))
  assert.ok(gain < 0.025 && power < 0.05, JSON.stringify(points))
  return { gain, power, middle: points[3] }
}
await project(
  'crossfade',
  async ({ page, input, shot, click, btn, render }) => {
    const v = page.locator('.V1 .clip'),
      a = page.locator('.A1 .clip')
    await v.click()
    await input('길이 초', 4)
    await a.click()
    await input('시작 초', 2)
    await v.click({ modifiers: ['Shift'] })
    const box = page.locator('.crossfade-panel')
    await box.getByText('V1 → A1 · 60f').waitFor()
    await click('일정 파워')
    assert.equal(await btn('일정 파워').getAttribute('aria-pressed'), 'true')
    await shot()
    await click('교차 페이드 제거')
    assert.equal(await btn('일정 파워').getAttribute('aria-pressed'), 'false')
    await click('실행 취소')
    assert.equal(await btn('일정 파워').getAttribute('aria-pressed'), 'true')
    await click('편집 명령')
    await page.getByLabel('편집 지시').fill('교차 페이드 선형')
    await click('변경 미리보기')
    await btn('한 번에 적용').waitFor()
    assert.match(await page.locator('.review').innerText(), /V1 → A1 · 선형/)
    await click('한 번에 적용')
    await click('명령 닫기')
    assert.equal(await btn('선형').getAttribute('aria-pressed'), 'true')
    await click('실행 취소')
    await page.locator('.saved[title="저장됨"]').waitFor()
    await page.reload()
    await v.waitFor()
    assert.equal(await v.getAttribute('data-start'), '0')
    assert.equal(await a.getAttribute('data-start'), '60')
    await click('내보내기')
    await click('WAV 오디오')
    const dl = page.waitForEvent('download', { timeout: 30000 })
    await click('WAV로 저장')
    const wav = dir + '/crossfade.wav'
    await (await dl).saveAs(wav)
    await page.locator('dialog').waitFor({ state: 'hidden' })
    const pcm = measure(wav)
    const { output, codes } = await render()
    assert.equal(codes.length, 180)
    assert.deepEqual(
      codes.slice(0, 120),
      Array.from({ length: 120 }, (_, i) => i),
    )
    return { pcm, aac: measure(output), frames: codes.length }
  },
  [left, right],
)
