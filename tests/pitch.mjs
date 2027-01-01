import { project } from './edit-kit.mjs'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const dir = '.loop/evidence/' + (process.env.RUN || 'local')
mkdirSync(dir, { recursive: true })
const file = dir + '/pitch-input.mp4'
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-y',
  '-i',
  '.loop/media/A.mp4',
  '-f',
  'lavfi',
  '-i',
  'sine=frequency=217:sample_rate=48000:duration=10',
  '-map',
  '0:v',
  '-map',
  '1:a',
  '-c:v',
  'copy',
  '-c:a',
  'aac',
  '-b:a',
  '192k',
  file,
])
function read(file, seconds, expected) {
  const bytes = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', file, '-af', 'pan=mono|c0=c0', '-ar', '48000', '-f', 'f32le', 'pipe:1'],
    { maxBuffer: 6e6 },
  )
  const data = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4)
  assert.ok(Math.abs(data.length - seconds * 48000) < 2048)
  const frequencies = []
  let maxStep = 0
  for (let i = 0; i < seconds; i++) {
    const first = i * 48000 + 2400,
      last = first + 43200
    let power = 0,
      n = 0,
      lo = 0,
      hi = 0
    for (let j = first; j < last; j++) {
      const v = data[j]
      assert.ok(Number.isFinite(v))
      power += v * v
      maxStep = Math.max(maxStep, Math.abs(v - data[j - 1]))
      if (v > 0 && data[j - 1] <= 0) {
        if (!n) lo = j
        hi = j
        n++
      }
    }
    const hz = (48000 * (n - 1)) / (hi - lo)
    assert.ok(power / 43200 > 0.004 && Math.abs(hz - expected) < 2, JSON.stringify({ i, hz, power }))
    frequencies.push(+hz.toFixed(2))
  }
  assert.ok(maxStep < 0.025, 'step ' + maxStep)
  return { frequencies, maxStep }
}

await project(
  'pitch',
  async ({ page, click, input, jump, shot, key, render, total }) => {
    const reveal = async () => {
      if (!(await page.locator('.retime[open]').count())) await page.locator('.retime summary').click()
    }
    const wav = async (name) => {
      const path = dir + '/pitch-' + name + '.wav'
      await click('내보내기')
      await click('WAV 오디오')
      const dl = page.waitForEvent('download')
      await click('WAV로 저장')
      await (await dl).saveAs(path)
      await page.locator('dialog').waitFor({ state: 'hidden' })
      return path
    }
    await click('클립 pitch-input.mp4')
    await reveal()
    await click('2×')
    const pitch = page.getByLabel('음높이 유지', { exact: true })
    assert.ok(!(await pitch.isChecked()))
    await click('속도 적용')
    await total(5)
    const normal = read(await wav('normal'), 5, 434)
    await reveal()
    await pitch.check()
    await page.getByLabel('역재생', { exact: true }).check()
    await click('속도 적용')
    await reveal()
    await shot()
    const kept = await wav('kept')
    const result = read(kept, 5, 217)
    await jump(43)
    await key('s')
    await page.locator('.V1 .clip').nth(1).waitFor()
    const split = await wav('split')
    assert.ok(readFileSync(split).equals(readFileSync(kept)), 'split changed stretched PCM')
    await key('Control+z')
    await page.locator('.V1 .clip').nth(1).waitFor({ state: 'detached' })
    await click('클립 pitch-input.mp4')
    await reveal()
    await page.getByLabel('역재생', { exact: true }).uncheck()
    await page.getByLabel('속도 램프').check()
    await input('시작 속도', 50)
    await input('종료 속도', 150)
    await click('속도 적용')
    await total(10)
    await page.waitForSelector('.saved[title="저장됨"]')
    await page.reload()
    await total(10)
    await click('클립 pitch-input.mp4')
    await reveal()
    assert.ok(await pitch.isChecked())
    await shot('-ramp')
    const { codes, output } = await render()
    assert.equal(codes.length, 300)
    for (let f = 0; f < 300; f++) assert.equal(codes[f], Math.floor(f * 0.5 + (f * f) / 600 + 0.0003))
    return { input: 217, normal, result, matchedSplit: 43, ramp: read(output, 10, 217) }
  },
  [file],
)
