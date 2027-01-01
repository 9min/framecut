import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'
import { inspect, file, dir } from './stereo-fixture.mjs'

await project(
  'split-stereo',
  async ({ page, click, btn, shot, input }) => {
    const v = page.locator('.V1 .clip'),
      a = page.locator('.A1 .clip'),
      b = page.locator('.A2 .clip')
    const channel = page.getByLabel('소스 오디오 채널')
    const client = new Client({ name: 'framecut-stereo', version: '1' })
    try {
      await client.connect(new StdioClientTransport({ command: process.execPath, args: ['scripts/mcp.mjs'] }))
      async function invoke(name, args = {}) {
        const response = await client.callTool({ name, arguments: args })
        assert.ok(!response.isError, response.content[0].text)
        return JSON.parse(response.content[0].text)
      }
      const { code } = await invoke('editor_pair')
      await click('MCP 연결')
      await page.getByLabel('일회용 코드').fill(code)
      await click('이 프로젝트 연결')
      await page.locator('.connected').waitFor()
      const { projectId, revision, clips } = await invoke('editor_context')
      const { result } = await invoke('edit_preview', {
        projectId,
        revision,
        operations: [{ type: 'splitStereo', id: clips[0].id }],
      })
      assert.deepEqual(
        result.clips.filter((c) => c.lane[0] === 'A').map((c) => [c.lane, c.audioChannels]),
        [
          ['A1', 'left'],
          ['A2', 'right'],
        ],
      )
      assert.equal((await invoke('editor_context')).clips.length, 1)
      await click('MCP 연결')
      await click('연결 해제')
      await click('닫기')
    } finally {
      await client.close()
    }
    await v.click()
    await click('좌우 채널을 두 트랙으로 분리')
    await b.waitFor()
    assert.equal(await channel.inputValue(), 'right')
    assert.equal(await a.locator('.audio-tag').innerText(), 'L')
    assert.equal(await b.locator('.audio-tag').innerText(), 'R')
    await click('실행 취소')
    assert.equal(await b.count(), 0)
    assert.equal(await a.count(), 0)
    await v.click()
    await click('편집 명령')
    await page.getByLabel('편집 지시').fill('좌우 채널 분리')
    await click('변경 미리보기')
    await btn('한 번에 적용').waitFor()
    assert.match(await page.locator('.review').innerText(), /왼쪽 → A1 · 오른쪽 → A2/)
    await click('한 번에 적용')
    await click('명령 닫기')
    await a.click()
    assert.equal(await channel.inputValue(), 'left')
    await input('음량 값', -6)
    await b.click()
    assert.equal(+(await page.getByLabel('음량 값', { exact: true }).inputValue()), 0)
    await channel.scrollIntoViewIfNeeded()
    await shot()
    await page.locator('.saved[title="저장됨"]').waitFor()
    await page.reload()
    await v.click()
    assert.equal(await btn('클립 음소거').getAttribute('aria-pressed'), 'true')
    for (const lane of [a, b]) assert.equal(await lane.getAttribute('data-start'), '0')
    await click('내보내기')
    await click('WAV 오디오')
    const dl = page.waitForEvent('download', { timeout: 20000 })
    await click('WAV로 저장')
    const wav = dir + '/dual-mono.wav'
    await (await dl).saveAs(wav)
    const levels = inspect(wav)
    assert.deepEqual(levels[0], levels[1])
    assert.ok(
      Math.abs(levels[0][0] - 0.25 * 10 ** (-6 / 20)) < 0.002 && Math.abs(levels[0][1] - 0.055) < 0.002,
      JSON.stringify(levels),
    )
    return { levels, channels: ['left', 'right'], undo: true, restored: true }
  },
  [file],
)
