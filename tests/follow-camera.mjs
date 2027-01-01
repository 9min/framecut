import { execFileSync } from 'node:child_process'
import { project } from './edit-kit.mjs'
import assert from 'node:assert/strict'
function inspect(file) {
  const bytes = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', file, '-ac', '1', '-ar', '48000', '-f', 'f32le', 'pipe:1'],
    { maxBuffer: 3e6 },
  )
  const a = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4)
  const rate = 245 / 239
  const errors = []
  for (let second = 0; second < 8; second++) {
    const alt = second > 0 && second < 7
    const expected = alt ? (second + 0.525 - 1 / 30) / rate : second + 0.525
    function amplitude(hz) {
      let x = 0,
        y = 0
      for (let n = 48000 * second; n < 48000 * (second + 1); n++) {
        const ph = (n * 2 * Math.PI * hz) / 48000
        x += a[n] * Math.cos(ph)
        y += a[n] * Math.sin(ph)
      }
      return Math.hypot(x, y)
    }
    const loud = amplitude(alt ? 1100 * rate : 700)
    const other = amplitude(alt ? 700 : 1100 * rate)
    assert.ok(loud > 180 && other < loud * 0.02, JSON.stringify({ second, loud, other }))
    let energy = 0,
      t = 0
    for (let n = 48000 * second; n < 48000 * (second + 1); n++) {
      energy += a[n] * a[n]
      t += n * a[n] * a[n]
    }
    errors.push(Math.abs(t / energy / 48000 - expected) * 1000)
  }
  const max = Math.max(...errors)
  assert.ok(max < 1, JSON.stringify(errors))
  return { maxMs: +max.toFixed(4), pcm: bytes }
}
await project('follow-camera', async ({ page, jump, click, shot, key, input, render, folder }) => {
  await click('클립 B.mp4')
  await key('Delete')
  await click('클립 A.mp4')
  await input('길이 초', 8)
  await jump(0)
  await key('Shift+m')
  const change = async (f, n, next) => {
    await page.getByLabel('멀티캠 위치').fill(String(f))
    await page.locator('canvas[data-position="' + f + '"][data-camera="' + n + '"]').waitFor()
    await key(String(next))
  }
  await change(30, 1, 2)
  await change(210, 2, 1)
  await click('2번 두 지점 싱크')
  await input('2번 시작 싱크', 1)
  await input('2번 끝 싱크', 7)
  await click('타임라인에 적용')
  const middle = page.locator('.V1 .clip').nth(1)
  await middle.click()
  await key('Shift+u')

  await shot('-mode')
  await click('화면에 따라 전환')
  const tags = page.locator('.V1 [data-mic]')
  await tags.first().waitFor()
  assert.deepEqual(await tags.allTextContents(), ['MIC 1', 'MIC 2', 'MIC 1'])
  await click('실행 취소')
  await tags.first().waitFor({ state: 'hidden' })
  await middle.click()
  await click('멀티캠 오디오')
  await click('화면에 따라 전환')
  await page.locator('.saved[title="저장됨"]').waitFor()
  await page.reload()
  await tags.first().waitFor()
  await jump(100)
  const wav = async (name) => {
    await click('내보내기')
    await click('WAV 오디오')
    const download = page.waitForEvent('download')
    await click('WAV로 저장')
    const path = folder + '/follow-' + name + '.wav'
    await (await download).saveAs(path)
    await page.locator('dialog').waitFor({ state: 'hidden' })
    return inspect(path)
  }
  const raw = await wav('original')
  const { output, codes } = await render()
  assert.deepEqual(
    codes,
    Array.from({ length: 240 }, (_, f) => (f < 30 || f >= 210 ? f : 512 + f + 1 + Math.round((f * 6) / 239))),
  )
  const aac = inspect(output)
  await middle.click()
  await page.locator('.flatten-cameras summary').click()
  await shot()
  await click('3개 일반 컷으로 변환')
  await page.locator('.A1 .clip').nth(2).waitFor()
  assert.equal(await tags.count(), 0)
  const flat = await wav('flat')
  assert.equal(flat.pcm.equals(raw.pcm), true)
  return { frames: codes.length, wav: raw.maxMs, aac: aac.maxMs, flatBytes: raw.pcm.length }
})
