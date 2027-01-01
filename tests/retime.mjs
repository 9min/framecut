import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { project } from './edit-kit.mjs'
await project('retime', async ({ page, click, jump, shot, total, input, render }) => {
  await total(20)
  await click('클립 A.mp4')
  const speed = page.locator('.retime summary')
  const reveal = async () => {
    if (!(await page.locator('.retime[open]').count())) await speed.click()
  }
  await reveal()
  await click('2×')
  await page.getByLabel('역재생', { exact: true }).check()
  await click('속도 적용')
  await total(15)
  await click('실행 취소')
  await total(20)
  await reveal()
  assert.equal(await page.getByLabel('시작 속도').inputValue(), '100', 'undo should reset the speed shown')
  assert.equal(await page.getByLabel('역재생', { exact: true }).isChecked(), false)
  await click('다시 실행')
  await total(15)
  await reveal()
  assert.equal(await page.getByLabel('시작 속도').inputValue(), '200', 'redo should restore the speed shown')
  await jump(105)
  await page.waitForSelector('canvas[data-frame="105"]')
  await click('클립 B.mp4')
  await reveal()
  await page.getByLabel('속도 램프').check()
  await input('시작 속도', 50)
  await input('종료 속도', 150)
  await click('속도 적용')
  await jump(180)
  await shot()
  await click('정지 화면 삽입')
  await total(17)
  await click('실행 취소')
  await total(15)
  await click('다시 실행')
  await total(17)
  await page.waitForSelector('.saved[title="저장됨"]')
  await page.reload()
  await total(17)
  const { codes, output } = await render()
  assert.equal(codes.length, 510)
  for (let i = 0; i < 510; i++) {
    const x = i - 150 - (i >= 240 ? 60 : i >= 180 ? i - 180 : 0)
    const expected = i < 150 ? 299 - i * 2 : 512 + Math.floor(0.5 * x + (x * x) / 600 + 0.0003)
    assert.equal(codes[i], expected, 'frame ' + i)
  }
  const raw = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', output, '-ac', '1', '-ar', '48000', '-f', 'f32le', 'pipe:1'],
    { maxBuffer: 8e6 },
  )
  const samples = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4)
  const peaks = []
  for (let i = 0; i < 10; i++) {
    const rev = (i + 1) * 0.5 - 0.2625,
      forward = (-300 + Math.sqrt(90000 + 2400 * (30 * i + 15.75))) / 2
    peaks.push(rev, 5 + (forward + (forward >= 30 ? 60 : 0)) / 30)
  }
  const diff = peaks.map((t) => {
    const j = Math.round(48000 * t)
    let energy = 0,
      center = 0
    for (let i = j - 6000; i < j + 6000; i++) {
      const e = samples[i] ** 2
      energy += e
      center += e * (i - j)
    }
    assert.ok(energy > 1, 'missing ' + t)
    return Math.round((center / energy / 48) * 100) / 100
  })
  assert.ok(
    diff.every((x) => Math.abs(x) < 3),
    JSON.stringify(diff),
  )
  assert.ok(samples.slice(6.1 * 48000, 7.9 * 48000).every((x) => Math.abs(x) < 0.001))
  return {
    frames: codes.length,
    pulses: diff.length,
    maxErrorMs: Math.max(...diff.map(Math.abs)),
    silentHold: true,
  }
})
