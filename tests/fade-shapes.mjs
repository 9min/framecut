import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { project } from './edit-kit.mjs'

function levels(file) {
  const pcm = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', file, '-af', 'pan=mono|c0=c0', '-ar', '48000', '-f', 'f32le', 'pipe:1'],
    { maxBuffer: 4096000 },
  )
  const samples = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.byteLength / 4)
  return Array.from({ length: 10 }, (_, i) => {
    const peak = samples.subarray(48000 * i + 24480, 48000 * i + 25920)
    return Math.sqrt(peak.reduce((s, n) => s + n * n, 0))
  })
}
await project(
  'fade-shapes',
  async ({ page, input, click, shot, jump, folder }) => {
    await page.locator('.V1 canvas.video-wave').waitFor()
    const curve = page.getByLabel('페이드 인 곡선')
    assert.ok(await curve.isDisabled())
    await input('페이드 인 초', 2)
    await curve.selectOption('power')
    await click('실행 취소')
    assert.equal(await curve.inputValue(), 'linear')
    await click('다시 실행')
    assert.equal(await curve.inputValue(), 'power')
    await click('편집 명령')
    await page.getByLabel('편집 지시').fill('페이드 아웃 2초 S자')
    await click('변경 미리보기')
    await click('한 번에 적용')
    await click('명령 닫기')
    const out = page.getByLabel('페이드 아웃 곡선')
    assert.equal(await out.inputValue(), 'smooth')
    await out.scrollIntoViewIfNeeded()
    await shot()
    await jump(30)
    await click('분할 (S)')
    await page.locator('.saved[title="저장됨"]').waitFor()
    await page.reload()
    await page.locator('.V1 canvas.video-wave').nth(1).waitFor()
    await page.locator('.V1 .clip[data-start="30"]').click()
    assert.equal(await curve.inputValue(), 'power')
    assert.equal(await out.inputValue(), 'smooth')
    assert.equal(+(await page.getByLabel('페이드 인 초', { exact: true }).inputValue()), 1)
    await click('내보내기')
    await click('WAV 오디오')
    const download = page.waitForEvent('download', { timeout: 40000 })
    await click('WAV로 저장')
    const wav = folder + '/fade-shapes.wav'
    await (await download).saveAs(wav)
    const source = levels('.loop/media/A.mp4')
    const measured = levels(wav).map((g, i) => g / source[i])
    const expected = measured.map((_, i) => {
      const t = i + 0.525
      const end = Math.min(1, (10 - t) / 2)
      return Math.sin((Math.PI / 2) * Math.min(1, t / 2)) * end * end * (3 - 2 * end)
    })
    const worst = Math.max(...measured.map((v, i) => Math.abs(v - expected[i])))
    assert.ok(worst < 0.003, JSON.stringify({ measured, expected, worst }))
    return { measured: measured.map((v) => +v.toFixed(5)), worst }
  },
  ['A'],
)
