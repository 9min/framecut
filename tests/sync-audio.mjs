import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'
const delta = 37
const sources = ['A', 'B'].map((name, j) => {
  const samples = new Float32Array(480000)
  const pulses = [
    0.29, 0.44, 0.66, 1.37, 2.06, 2.38, 2.51, 3.94, 4.24, 4.41, 5.03, 5.8, 6.1, 6.36, 6.98, 7.52, 8.25,
  ]
  for (let i = 0; i < samples.length; i++) {
    const s = (i - j * delta * 1600) / 48000
    const gain = pulses.reduce(
      (acc, t, k) =>
        acc + (s >= t && s < t + 0.11 ? Math.sin(((s - t) / 0.11) * Math.PI) * (0.3 + 0.1 * (k % 5)) : 0),
      0,
    )
    samples[i] = gain * (j ? -0.29 : 1) * Math.sin(2 * Math.PI * 440 * s) + 0.001 * Math.sin(i * 1.512)
  }
  const file = '.loop/media/align-' + name + '.mp4'
  execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-y',
      '-i',
      '.loop/media/' + name + '.mp4',
      '-f',
      'f32le',
      '-ar',
      '48000',
      '-ac',
      '1',
      '-i',
      '-',
      '-map',
      '0:v',
      '-map',
      '1:a',
      '-c:v',
      'copy',
      '-c:a',
      'aac',
      file,
    ],
    { input: Buffer.from(samples.buffer) },
  )
  return file
})
await project(
  'sync-audio',
  async ({ page, click, key, input, shot, render }) => {
    await click('클립 align-B.mp4')
    await key('Delete')
    await click('클립 align-A.mp4')
    await click('멀티캠 편집')
    await input('2번 싱크', -8)
    await click('2번 자동 싱크')
    const result = page.locator('.sync-suggestion')
    await result.getByText(/프레임|소리를 찾지|반복/).waitFor()
    const summary = await result.innerText()
    assert.match(summary, /\+37프레임/)
    assert.equal(await page.getByLabel('2번 싱크').inputValue(), '-8')
    await shot()
    await click('싱크 반영')
    assert.equal(await page.getByLabel('2번 싱크').inputValue(), '37')
    const at = async (f) => {
      await page.getByLabel('멀티캠 위치').fill(String(f))
      await page.locator('.cam-grid canvas[data-frame="' + f + '"]').waitFor()
    }
    await at(60)
    await key('2')
    await at(180)
    await key('1')
    await click('타임라인에 적용')
    await click('클립 align-B.mp4')
    await click('편집 명령')
    await page.getByPlaceholder('편집할 내용을 입력하세요').fill('2번 카메라 자동 싱크')
    await click('변경 미리보기')
    await page.getByRole('button', { name: '한 번에 적용' }).waitFor()
    await shot('-chat')
    await click('한 번에 적용')
    const { codes } = await render()
    assert.deepEqual(
      codes,
      Array.from({ length: 300 }, (_, i) => i + (i >= 60 && i < 180 ? 512 + delta : 0)),
    )
    return { summary, delta, frames: codes.length }
  },
  sources,
)
