import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'
await project('sequence-nav', async ({ page, click, key, jump, btn, input, shot }) => {
  await click('클립 A.mp4')
  await input('길이 초', 4)
  await click('클립 B.mp4')
  await input('시작 초', 4)
  await input('길이 초', 4)
  const current = (n) => page.locator('.stage canvas[data-frame="' + n + '"]').waitFor()
  const nest = async (name) => {
    await key('Control+a')
    await click('시퀀스 중첩')
    await page.getByLabel('시퀀스 이름').fill(name)
    await click('중첩 만들기')
    await page.locator('.clip[data-sequence]').first().waitFor()
  }
  await jump(20)
  await nest('현장')
  await click('현장 시퀀스 추가')
  const parts = page.locator('.V1 .clip[data-sequence]')
  await parts.nth(1).waitFor()
  await jump(270)
  await key('s')
  await parts.nth(2).waitFor()
  await parts.nth(2).click()
  await jump(301)
  await click('시퀀스 열기')
  await current(61)
  await nest('인터뷰')
  await click('시퀀스 열기')
  await current(61)
  await jump(91)
  await click('시퀀스 경로')
  await btn('메인 시퀀스로').waitFor()
  assert.deepEqual(await page.locator('.path-tree time').allTextContents(), [
    '00:00:11:01',
    '00:00:03:01',
    '00:00:03:01',
  ])
  await shot()
  await page.setViewportSize({ width: 390, height: 650 })
  await shot('-narrow')
  assert.ok(await page.locator('.path-tree').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await page.setViewportSize({ width: 1440, height: 900 })
  await click('메인 시퀀스로')
  await current(331)
  assert.equal(await parts.nth(2).getAttribute('aria-pressed'), 'true')
  assert.equal(await btn('상위 시퀀스로').count(), 0)
  await click('실행 취소')
  await current(91)
  await click('시퀀스 경로')
  await click('1단계 시퀀스로')
  await current(91)
  assert.equal(await parts.first().getAttribute('aria-pressed'), 'true')
  await click('시퀀스 열기')
  await jump(5)
  await click('시퀀스 경로')
  assert.match(await btn('메인 시퀀스로').innerText(), /첫 장/)
  await click('닫기')
  await click('편집 명령')
  await page.getByPlaceholder('편집할 내용을 입력하세요').fill('메인 시퀀스로')
  await click('변경 미리보기')
  await click('한 번에 적용')
  await current(270)
  assert.equal(await parts.nth(2).getAttribute('aria-pressed'), 'true')
  await page.locator('.saved[title="저장됨"]').waitFor()
  await page.reload()
  await current(270)
  assert.equal(await parts.nth(2).getAttribute('aria-pressed'), 'true')
  await jump(331)
  const client = new Client({ name: 'framecut-sequence-levels', version: '1.0' })
  const call = async (name, args = {}) => {
    const data = await client.callTool({ name, arguments: args })
    assert.ok(!data.isError, data.content[0].text)
    return JSON.parse(data.content[0].text)
  }
  try {
    await client.connect(new StdioClientTransport({ command: process.execPath, args: ['scripts/mcp.mjs'] }))
    const { code } = await call('editor_pair')
    await click('MCP 연결')
    await page.getByLabel('일회용 코드').fill(code)
    await click('이 프로젝트 연결')
    await page.locator('.connected').waitFor()
    const start = await call('editor_context')
    const id = start.clips.find((c) => c.start === 270).id
    const apply = async (ctx, op) => {
      const { projectId, revision } = ctx
      const { previewId } = await call('edit_preview', { projectId, revision, operations: [op] })
      assert.equal((await call('editor_context')).revision, revision)
      const pending = call('edit_apply', { projectId, revision, previewId, requestId: 'jump-' + revision })
      await click('편집 적용')
      await pending
      return call('editor_context')
    }
    const parent = await apply(start, { type: 'openSequence', id })
    assert.equal(parent.head, 91)
    const inner = await apply(parent, { type: 'openSequence', id: parent.clips.find((c) => c.sequence).id })
    assert.equal(inner.head, 91)
    assert.equal(inner.path.length, 2)
    const positions = await call('editor_transport', {
      projectId: inner.projectId,
      revision: inner.revision,
      control: { type: 'find_sequence', sequence: inner.path.at(-1), sourceFrame: 91 },
    })
    assert.equal(positions.total, 2)
    assert.deepEqual(
      positions.uses.map((x) => x.at),
      [91, 331],
    )
    assert.equal(positions.uses[1].clipId, id)
    assert.equal((await call('editor_context')).head, 91)
    await call('editor_transport', {
      projectId: inner.projectId,
      revision: inner.revision,
      control: { type: 'open_panel', name: 'sequencePath' },
    })
    await click('상위 화면 비교')
    await page.locator('canvas[aria-label="상위 시퀀스 화면"][data-output="332"]').waitFor()
    await click('닫기')
    assert.equal((await call('editor_context')).revision, inner.revision)
    const root = await apply(inner, { type: 'closeSequence', depth: 0 })
    assert.equal(root.head, 331)
    await current(331)
    assert.equal(await parts.nth(2).getAttribute('aria-pressed'), 'true')
    await click('MCP 연결')
    await click('연결 해제')
    await click('닫기')
  } finally {
    await client.close()
  }
  return { at: 331, edge: 270, inside: 91, restored: true, mcp: true }
})
