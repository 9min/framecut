import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
export function inspect(file, pinned = false) {
  const bytes = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', file, '-ac', '1', '-ar', '48000', '-f', 'f32le', 'pipe:1'],
    { maxBuffer: 3e6 },
  )
  const a = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4)
  const rate = 245 / 239
  const errors = []
  for (let second = 0; second < 8; second++) {
    const alt = pinned || (second > 0 && second < 7)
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

export async function createRun(page, click, input, key, jump) {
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

  return middle
}
