import { project } from './edit-kit.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
await project(
  'volume',
  async ({ page, click, btn, key, jump, input, render, shot }) => {
    await click('클립 A.mp4')
    await jump(0)
    await page.locator('.volume-ui summary').click()
    await click('음량 키프레임 추가')
    await jump(60)
    await input('음량 키프레임 값', -12)
    await jump(120)
    await click('음량 키프레임 추가')
    await jump(180)
    await input('음량 키프레임 값', 0)
    const points = page.locator('.volume-ui circle')
    assert.equal(await points.count(), 4)
    await click('이전 음량 키프레임')
    await page.locator('canvas[data-frame="120"]').waitFor()
    const graph = page.locator('.volume-ui svg[role="img"]')
    await graph.scrollIntoViewIfNeeded()
    const area = await graph.boundingBox()
    await page.mouse.click(area.x + area.width * 0.84, area.y + area.height * 0.4)
    assert.equal(await points.count(), 5)
    await key('Meta+z')
    assert.equal(await points.count(), 4)
    await shot()
    await jump(90)
    await key('s')
    await page.waitForSelector('.saved[title="저장됨"]')
    await page.reload()
    await page.locator('.V1 .clip').nth(1).waitFor()
    const { output, codes } = await render()
    assert.equal(codes.length, 300)
    const bytes = execFileSync(
      'ffmpeg',
      ['-v', 'error', '-i', output, '-af', 'pan=mono|c0=c0', '-ar', '48000', '-f', 'f32le', 'pipe:1'],
      { maxBuffer: 4194304 },
    )
    const data = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4)
    const energy = Array.from({ length: 10 }, (_, s) => {
      let sum = 0
      for (let i = 48000 * s + 20000; i < 48000 * s + 30000; i++) sum += data[i] ** 2
      return sum
    })
    const levels = energy.map((e) => 10 * Math.log10(e / energy[9]))
    for (const [i, expected] of [-3.15, -9.15, -12, -12, -8.85, -2.85, 0, 0, 0, 0].entries())
      assert.ok(Math.abs(levels[i] - expected) < 0.4, JSON.stringify(levels))
    await btn('내보내기').waitFor()
    return { aacGain: levels, splitAt: 90, frames: codes.length }
  },
  ['A'],
)
