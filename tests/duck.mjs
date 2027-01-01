import { project } from './edit-kit.mjs'
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
const dir = '.loop/evidence/' + (process.env.RUN || 'local')
mkdirSync(dir, { recursive: true })
const bed = dir + '/bed.wav'
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-y',
  '-f',
  'lavfi',
  '-i',
  'sine=frequency=200:sample_rate=48000:duration=10',
  bed,
])
await project(
  'duck',
  async ({ page, click, key, shot, folder }) => {
    await click('클립 bed.wav')
    await click('자동 덕킹')
    assert.equal(await page.getByLabel('기준 트랙').inputValue(), 'V1')
    await click('구간 분석')
    await page.getByText('10개 구간 · 키프레임 40개').waitFor()
    await shot()
    await click('덕킹 적용')
    await page.locator('.volume-ui summary').click()
    // The graph mounts with the on-demand inspector fields.
    await page.locator('.volume-ui svg[role="img"]').waitFor()
    assert.equal(await page.locator('.volume-ui circle').count(), 40)
    await key('Meta+z')
    assert.equal(await page.locator('.volume-ui circle').count(), 0)
    await click('편집 명령')
    await page.getByLabel('편집 지시').fill('V1 기준 덕킹 -12dB')
    await click('변경 미리보기')
    await page.getByText(/V1 기준 덕킹 · 10개 구간/).waitFor()
    await click('한 번에 적용')
    await click('명령 닫기')
    await click('V1 켜기/끄기')
    await page.waitForSelector('.saved[title="저장됨"]')
    await page.reload()
    await page.locator('.A1 .clip').waitFor()
    await click('내보내기')
    await click('WAV 오디오')
    const dl = page.waitForEvent('download')
    await click('WAV로 저장')
    const file = folder + '/duck.wav'
    await (await dl).saveAs(file)
    const raw = execFileSync(
      'ffmpeg',
      ['-v', 'error', '-i', file, '-af', 'pan=mono|c0=c0', '-f', 'f32le', 'pipe:1'],
      { maxBuffer: 3e6 },
    )
    const pcm = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4)
    function energy(t) {
      const start = Math.round(t * 48000)
      let p = 0
      for (let j = start; j < start + 1440; j++) p += pcm[j] ** 2
      return p
    }
    const levels = Array.from({ length: 10 }, (_, s) => 10 * Math.log10(energy(s + 0.51) / energy(s + 0.1)))
    assert.ok(
      levels.every((x) => Math.abs(x + 12) < 0.02),
      JSON.stringify(levels),
    )
    return { ranges: 10, keys: 40, levels }
  },
  ['A', bed],
)
