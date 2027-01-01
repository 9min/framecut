import { chromium } from 'playwright'
import { preview } from 'vite'
import { WebSocketServer } from 'ws'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'

const folder = '.loop/evidence/' + (process.env.RUN || 'local')
mkdirSync(folder, { recursive: true })
const server = await preview({ preview: { host: '127.0.0.1', port: 5198, strictPort: true } })
const browser = await chromium.launch({ channel: 'chrome' })
const relay = new WebSocketServer({ host: '127.0.0.1', port: 0 })
if (!relay.address()) await once(relay, 'listening')
const code = String(relay.address().port) + '.' + 'a'.repeat(40)
let sockets = 0
relay.on('connection', () => sockets++)
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(6000)
const btn = (name) => page.getByRole('button', { name, exact: true })
const click = (name) => btn(name).click()
const start = async () => {
  await page.getByLabel('일회용 코드').fill(code)
  await click('이 프로젝트 연결')
  await btn('연결 취소').waitFor()
}
const fail = new Set(['connection', 'tools'])
const requested = []
let notify, release
const blocked = new Promise((res) => (notify = res))
const unblock = new Promise((res) => (release = res))
await page.route(/\/assets\/(connection|bridge|tools)-[^/]+\.js(?:\?.*)?$/, async (route) => {
  const key = route
    .request()
    .url()
    .match(/\/assets\/(connection|bridge|tools)-/)[1]
  requested.push(key)
  if (fail.has(key)) return route.abort('internetdisconnected')
  if (key === 'bridge') {
    notify()
    await unblock
  }
  await route.continue()
})
const wait = (emitter, name) => once(emitter, name, { signal: AbortSignal.timeout(6500) })
try {
  await page.goto('http://127.0.0.1:5198')
  await page.waitForSelector('canvas[data-frame]')
  assert.deepEqual(requested, [])
  await click('MCP 연결')
  await btn('연결 화면 다시 시도').waitFor()
  fail.delete('connection')
  await click('연결 화면 다시 시도')
  await click('외부 도구')
  await btn('외부 도구 다시 시도').waitFor()
  fail.delete('tools')
  await click('외부 도구 다시 시도')
  await page.locator('dialog input').first().waitFor()
  await click('편집기 제어')
  await start()
  await Promise.race([
    blocked,
    new Promise((_, reject) => setTimeout(() => reject(Error('연결 대기 실패')), 5000).unref()),
  ])
  await click('연결 취소')
  await page.getByText('연결 취소됨').waitFor()
  await page.keyboard.press('Escape')
  await click('프로젝트 메뉴')
  await page.getByRole('dialog').getByRole('button', { name: '새 프로젝트', exact: true }).click()
  await page.waitForFunction(() => document.querySelectorAll('.clip').length === 0)
  const finished = page.waitForResponse(/\/assets\/bridge-[^/]+\.js/)
  release()
  await finished
  await page.waitForFunction(() =>
    performance.getEntriesByType('resource').some((e) => e.name.match(/\/assets\/bridge-/)),
  )
  await page.waitForTimeout(250)
  assert.equal(sockets, 0, '이미 취소한 요청이 다른 프로젝트에 연결됨')
  await click('MCP 연결')
  const first = wait(relay, 'connection')
  await start()
  const [pending] = await first
  const canceled = wait(pending, 'close')
  await page.keyboard.press('Escape')
  await canceled
  await click('MCP 연결')
  await page.getByText('연결 안 됨', { exact: true }).waitFor()
  const handshake = wait(relay, 'connection')
  await start()
  const [ready] = await handshake
  ready.send(JSON.stringify({ kind: 'paired' }))
  await page.locator('.mcp-button.connected').waitFor()
  const response = wait(ready, 'message')
  ready.send(JSON.stringify({ id: 'ctx', name: 'editor_context', args: {} }))
  const ctx = JSON.parse((await response)[0].toString())
  assert.equal(ctx.id, 'ctx')
  assert.ok(!ctx.error, ctx.error)
  assert.deepEqual(ctx.data.clips, [])
  const closing = wait(ready, 'close')
  await click('프로젝트 메뉴')
  await page.getByRole('dialog').getByRole('button', { name: '새 프로젝트', exact: true }).click()
  await closing
  await click('MCP 연결')
  await page.getByText('연결 안 됨', { exact: true }).waitFor()
  assert.equal(sockets, 2)
  assert.deepEqual(errors, [])
  const result = { sockets, requested, canceledBeforeLoad: true, disconnectedOnSwitch: true, errors }
  writeFileSync(folder + '/connection.json', JSON.stringify(result, null, 2))
  console.log('PASS connection', result)
} catch (e) {
  await page.screenshot({ path: folder + '/connection-fail.png' })
  console.log(errors, requested, sockets)
  throw e
} finally {
  release()
  relay.close()
  await browser.close()
  await server.close()
}
