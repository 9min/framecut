import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { execFileSync } from 'node:child_process'
import { project } from './edit-kit.mjs'
import assert from 'node:assert/strict'
function checkSound(output, expectedRate) {
  const b = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', output, '-ac', '1', '-ar', '48000', '-f', 'f32le', 'pipe:1'],
    { maxBuffer: 2400000 },
  )
  const a = new Float32Array(b.buffer, b.byteOffset, b.length / 4)
  const tone = (hz) => {
    let x = 0,
      y = 0
    for (let i = 0; i < a.length; i++) {
      const phase = (i * 2 * Math.PI * hz) / 48000
      x += a[i] * Math.cos(phase)
      y += a[i] * Math.sin(phase)
    }
    return Math.hypot(x, y)
  }
  // Assert that the chosen microphone is audible, with no bleed from the reference.
  const alt = tone(1100 * expectedRate),
    reference = tone(700)
  assert.ok(alt > 800 && reference < alt * 0.02, JSON.stringify({ alt, reference }))
  const errors = []
  for (let i = 0; i < 8; i++) {
    const time = (i + 0.525 - 1 / 30) / expectedRate
    let e = 0,
      t = 0,
      cycles = 0
    for (let n = Math.floor((time - 0.1) * 48000); n < (time + 0.1) * 48000; n++) {
      const energy = a[n] ** 2
      e += energy
      t += n * energy
      if (a[n] > 0 && a[n - 1] <= 0) cycles++
    }
    assert.ok(e > 30 && cycles > 35, JSON.stringify({ i, e, cycles }))
    errors.push((t / e / 48000 - time) * 1000)
  }
  const max = Math.max(...errors.map(Math.abs))
  assert.ok(max < 1, JSON.stringify(errors))
  return +max.toFixed(4)
}
await project('camera-audio', async ({ page, jump, click, shot, key, input, render, folder }) => {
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
  const selector = page.getByLabel('주 음원', { exact: true })
  assert.equal(await selector.inputValue(), '0')
  await selector.selectOption('2')
  await page.getByLabel('2번 카메라 오디오 가져오기').uncheck()
  assert.equal(await selector.inputValue(), '0')
  await page.getByLabel('2번 카메라 오디오 가져오기').check()
  await selector.selectOption('2')
  await shot('-routing')
  await page.setViewportSize({ width: 390, height: 670 })
  const panel = page.locator('.mic-panel')
  assert.ok(await panel.evaluate((x) => x.scrollWidth <= x.clientWidth + 1))
  await shot('-narrow')
  await page.setViewportSize({ width: 1440, height: 900 })
  await click('2개 트랙에 가져오기')
  const audio = page.locator('.A2 .clip')
  await audio.waitFor()
  assert.equal(await page.locator('.A1 .clip').count(), 1)
  await click('실행 취소')
  assert.equal(await page.locator('.A2').count(), 0)
  await middle.click()
  await click('멀티캠 오디오')
  await click('취소')
  const client = new Client({ name: 'framecut-camera-sound', version: '1.0' })
  const call = async (name, args = {}) => {
    const value = await client.callTool({ name, arguments: args })
    assert.ok(!value.isError, value.content[0].text)
    return JSON.parse(value.content[0].text)
  }
  try {
    await client.connect(new StdioClientTransport({ command: process.execPath, args: ['scripts/mcp.mjs'] }))
    const { code } = await call('editor_pair')
    await click('MCP 연결')
    await page.getByLabel('일회용 코드').fill(code)
    await click('이 프로젝트 연결')
    await page.locator('.connected').waitFor()
    const ctx = await call('editor_context')
    const scope = { projectId: ctx.projectId, revision: ctx.revision }
    const id = ctx.clips.find((c) => c.start === 30).id
    const preview = await call('edit_preview', {
      ...scope,
      operations: [{ type: 'cameraAudio', id, cameras: [1, 2], listen: 2 }],
    })
    assert.match(preview.changes[0], /2번 → A2.*싱크 보정/)
    assert.equal(await audio.count(), 0)
    const applied = call('edit_apply', {
      ...scope,
      previewId: preview.previewId,
      requestId: 'audio-angles-1',
    })
    await click('편집 적용')
    await applied
    await audio.waitFor()
    const after = await call('editor_context')
    assert.ok(after.clips.filter((x) => x.lane === 'V1').every((c) => c.muted))
    assert.equal(after.clips.find((c) => c.lane === 'A1').muted, true)
    assert.equal(after.clips.find((c) => c.lane === 'A2').muted, false)
    await click('MCP 연결')
    await click('연결 해제')
    await click('닫기')
  } finally {
    await client.close()
  }
  await page.locator('.saved[title="저장됨"]').waitFor()
  await page.reload()
  await audio.waitFor()
  await jump(88)
  await shot()
  await click('내보내기')
  await click('WAV 오디오')
  const download = page.waitForEvent('download')
  await click('WAV로 저장')
  const wav = folder + '/camera-audio.wav'
  await (await download).saveAs(wav)
  await page.locator('dialog').waitFor({ state: 'hidden' })
  const { output, codes } = await render()
  assert.deepEqual(
    codes,
    Array.from({ length: 240 }, (_, f) => (f < 30 || f >= 210 ? f : 512 + f + 1 + Math.round((f * 6) / 239))),
  )
  const rate = 245 / 239
  return {
    tracks: 2,
    source: 2,
    pulses: 8,
    frames: codes.length,
    mcp: true,
    wavMaxMs: checkSound(wav, rate),
    aacMaxMs: checkSound(output, rate),
  }
})
