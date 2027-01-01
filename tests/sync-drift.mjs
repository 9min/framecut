import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { project } from './edit-kit.mjs'
const folder = '.loop/evidence/' + (process.env.RUN || 'local')
mkdirSync(folder, { recursive: true })
// Two 40s camera files. The same event at master frame 0 appears at +3f
// on B. By the end of the selected 35s take it appears at +13f.
const sr = 48000
const ref = new Float32Array(sr * 40)
let seed = 4791
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 4294967296
}
for (let center = 0.25; center < 39.8; center += 0.12 + 0.52 * random()) {
  const length = Math.floor(sr * (0.08 + 0.16 * random())),
    peak = 0.12 + 0.69 * random()
  for (let j = 0; j < length; j++) {
    const index = Math.floor(center * sr) + j - (length >> 1)
    ref[index] += peak * Math.sin((Math.PI * j) / length) * Math.sin((2 * Math.PI * 380 * index) / sr)
  }
}
const alternate = Float32Array.from(ref, (_, i) => {
  const t = Math.round((i - 3 * 1600) / (1 + 10 / 1049))
  return -0.48 * (ref[t] ?? 0) + 0.001 * Math.sin(i * 1.533)
})
const files = [ref, alternate].map((samples, i) => {
  const name = i ? 'B' : 'A'
  const path = folder + '/clock-' + name + '.mp4'
  execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-y',
      '-stream_loop',
      '3',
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
      '-t',
      '40',
      path,
    ],
    { input: Buffer.from(samples.buffer) },
  )
  return path
})
await project(
  'sync-drift',
  async ({ page, key, click, input, btn, shot }) => {
    await click('클립 clock-B.mp4')
    await key('Delete')
    await click('클립 clock-A.mp4')
    await input('길이 초', 35)
    await key('Shift+m')
    await click('2번 두 지점 싱크')
    await click('2번 싱크 변화 분석')
    await click('싱크 분석 닫기')
    assert.equal(await page.getByLabel('2번 끝 싱크', { exact: true }).inputValue(), '0')
    await click('2번 싱크 변화 분석')
    const suggestion = page.locator('.sync-suggestion')
    await suggestion.getByText(/상관도|구간 ·|일치하지/).waitFor({ timeout: 20000 })
    const summary = await suggestion.innerText()
    await shot()
    assert.match(summary, /3 → 13프레임/)
    assert.equal(await page.getByLabel('2번 시작 싱크', { exact: true }).inputValue(), '0')
    assert.equal(await page.locator('.sync-checks button').count(), 3)
    await click('중간 구간 싱크 확인')
    await page.locator('.cam-grid canvas[data-frame="524"]').waitFor()
    await click('두 지점 반영')
    assert.equal(await btn('2번 두 지점 싱크').innerText(), '3 → 13f')
    assert.equal(await page.getByLabel('2번 시작 싱크', { exact: true }).inputValue(), '3')
    assert.equal(await page.getByLabel('2번 끝 싱크', { exact: true }).inputValue(), '13')
    const slide = page.getByLabel('멀티캠 위치')
    await slide.fill('300')
    await page.locator('.cam-grid canvas[data-frame="300"]').waitFor()
    await key('2')
    await click('타임라인에 적용')
    await page.locator('.V1 .clip').nth(1).click()
    await click('편집 명령')
    await page.getByPlaceholder('편집할 내용을 입력하세요').fill('2번 카메라 두 지점 자동 싱크')
    await click('변경 미리보기')
    await btn('한 번에 적용').waitFor({ timeout: 20000 })
    await page.getByText(/2번 자동 싱크 · 3 → 13프레임/).waitFor()
    await shot('-chat')
    await click('한 번에 적용')
    await page.locator('.saved[title="저장됨"]').waitFor()
    await page.reload()
    await page.locator('.V1 .clip').nth(1).click()
    await key('Shift+m')
    await click('2번 두 지점 싱크')
    assert.equal(await page.getByLabel('2번 시작 싱크', { exact: true }).inputValue(), '3')
    assert.equal(await page.getByLabel('2번 끝 싱크', { exact: true }).inputValue(), '13')
    await click('취소')
    const client = new Client({ name: 'framecut-sync-test', version: '1.0' })
    async function call(name, args = {}) {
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
      const { operations, alignment } = await call('editor_analyze', {
        projectId: ctx.projectId,
        revision: ctx.revision,
        clipId: ctx.clips[0].id,
        analysis: { type: 'cameraSync', camera: 2, drift: true },
      })
      assert.deepEqual(
        alignment.calibration.points.map((x) => x.delta),
        [4, 8, 12],
      )
      assert.equal(alignment.calibration.start, 3)
      assert.equal(alignment.calibration.end, 13)
      assert.deepEqual(operations[0].angles[1].drift, ctx.clips[1].visual.drift)
      assert.equal((await call('editor_context')).revision, ctx.revision)
      await click('MCP 연결')
      await click('연결 해제')
    } finally {
      await client.close()
    }
    return { summary, automatic: true, chat: true, restored: true, mcp: true, seconds: 35 }
  },
  files,
)
