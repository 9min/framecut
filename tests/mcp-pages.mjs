import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
const folder = '.loop/evidence/' + (process.env.RUN || 'mcp-pages')
mkdirSync(folder, { recursive: true })
const b = await chromium.launch({ channel: 'chrome' })
const client = new Client({ name: 'framecut-page-test', version: '1' })
const page = await b.newPage({ viewport: { width: 1440, height: 900 } })
page.setDefaultTimeout(10000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const click = (name) => page.getByRole('button', { name, exact: true }).click()
let largest = 0,
  calls = 0
async function invoke(name, args = {}, expected = false) {
  const result = await client.callTool({ name, arguments: args })
  const text = result.content[0].text
  assert.equal(!!result.isError, expected, text.slice(0, 135))
  largest = Math.max(largest, Buffer.byteLength(text))
  calls++
  return JSON.parse(text)
}
try {
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ['scripts/mcp.mjs'] }))
  await page.goto('http://127.0.0.1:5180')
  await page.waitForSelector('canvas[data-frame]')
  await page.evaluate(async () => {
    const { initial, save } = await import('/src/store.ts')
    const { clip, validate } = await import('/src/model.ts')
    const s = initial(),
      p = s.project
    p.clips = Array.from({ length: 9000 }, (_, i) => ({
      ...clip(p.assets[i % 6], i * 30),
      id: 'shot-' + i,
      len: 30,
    }))
    p.notes = [{ id: 'first', frame: 150, text: '전환 점검', kind: 'edit', done: false }]
    p.markers = Array.from({ length: 135000 }, (_, i) => i * 2)
    s.revision = 1
    s.head = 269975
    s.selection = 'shot-8999'
    validate(p)
    await save(s, {})
  })
  await page.reload()
  await page.waitForSelector('canvas[data-frame="269975"]')
  const { code } = await invoke('editor_pair')
  await click('MCP 연결')
  await page.getByLabel('일회용 코드').fill(code)
  await click('이 프로젝트 연결')
  await page.locator('.connected').waitFor()
  const first = await invoke('editor_context')
  const { projectId, revision } = first
  const scope = { projectId, revision }
  const read = (section, opts = {}, bad = false) => invoke('editor_page', { ...scope, section, ...opts }, bad)
  assert.equal(first.pages.clips.total, 9000)
  assert.equal(first.pages.markers.total, 135000)
  assert.equal(first.notes, undefined)
  assert.equal(first.pages.notes, undefined)
  assert.ok(!JSON.stringify(first).includes('전환 점검'))
  assert.equal((await read('notes', { range: { a: 150, b: 180 } })).items[0].text, '전환 점검')
  const clips = await read('clips', { offset: first.pages.clips.nextOffset, limit: 7 })
  assert.equal(clips.items[0].id, 'shot-' + first.clips.length)
  assert.equal(clips.items.length, 7)
  const tail = await read('clips', { range: { a: 269970, b: 270000 } })
  assert.equal(tail.total, 1)
  assert.equal(tail.items[0].id, first.selection)
  assert.equal((await read('markers', { offset: 134999 })).items[0], 269998)
  const preview = await invoke('edit_preview', {
    ...scope,
    operations: [
      { type: 'change', id: first.selection, patch: { scale: 115 } },
      { type: 'editMarkers', mode: { kind: 'thin', every: 2 } },
    ],
  })
  const { previewId } = preview
  assert.equal(preview.result.pages.markers.total, 67501)
  const check = { matchIds: [first.selection] }
  assert.equal((await read('clips', check)).items[0].scale, 100)
  assert.equal((await read('clips', { ...check, previewId })).items[0].scale, 115)
  const applying = invoke('edit_apply', { ...scope, previewId, requestId: 'approve-batch' })
  await click('편집 적용')
  const applied = await applying
  assert.equal(applied.clipCount, 9000)
  assert.equal(applied.nextClipOffset, 500)
  await read('clips', { ...check, previewId }, true)
  const latest = await invoke('editor_context')
  assert.equal(latest.revision, revision + 1)
  assert.equal(latest.pages.markers.total, 67501)
  assert.equal((await read('clips', { ...check, revision: latest.revision })).items[0].scale, 115)
  await read('clips', { previewId, revision: latest.revision }, true)
  assert.equal((await invoke('editor_context')).revision, latest.revision)
  assert.deepEqual(errors, [])
  const proof = { calls, largest, clips: tail.items.length, remaining: latest.pages.markers.total }
  writeFileSync(folder + '/mcp-pages.json', JSON.stringify(proof, null, 2))
  console.log('PASS mcp-pages', proof)
} finally {
  await client.close()
  await b.close()
}
