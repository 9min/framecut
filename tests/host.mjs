import { createServer } from 'node:http'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { McpServer, WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/server'
import { z } from 'zod'
import assert from 'node:assert/strict'
let calls = 0
const srv = createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', 'http://127.0.0.1:5180')
  res.setHeader('Access-Control-Allow-Methods', 'POST,GET,DELETE,OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] ?? '*')
  res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id, MCP-Protocol-Version')
  if (req.method === 'OPTIONS') {
    res.writeHead(204)
    return res.end()
  }
  if (req.method !== 'POST') {
    res.writeHead(405)
    return res.end()
  }
  const m = new McpServer({ name: 'framecut-test-source', version: '1.0.0' })
  m.registerTool(
    'get_sample',
    { description: '시험용 오디오', inputSchema: z.object({ beats: z.number() }) },
    async ({ beats }) => {
      calls++
      return {
        content: [
          { type: 'text', text: 'beats=' + beats },
          {
            type: 'audio',
            mimeType: 'audio/mp4',
            data: readFileSync('public/demo/Altitude.m4a').toString('base64'),
          },
        ],
      }
    },
  )
  const tr = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })
  await m.connect(tr)
  let body = ''
  for await (const chunk of req) body += chunk
  const msg = new Request('http://127.0.0.1:' + srv.address().port + '/mcp', {
    method: 'POST',
    headers: req.headers,
    body,
  })
  const r = await tr.handleRequest(msg)
  res.writeHead(r.status, Object.fromEntries(r.headers))
  res.end(Buffer.from(await r.arrayBuffer()))
  await m.close()
})
srv.listen(0, '127.0.0.1')
await once(srv, 'listening')
const b = await chromium.launch({ channel: 'chrome' })
const p = await b.newPage()
p.setDefaultTimeout(8000)
p.on('pageerror', (e) => console.log(e.message))
p.on('console', (m) => {
  if (m.type() === 'error' && !m.text().includes('405')) console.error(m.text().slice(0, 130))
})
const btn = (name) => p.getByRole('button', { name, exact: true })
try {
  await p.goto('http://127.0.0.1:5180')
  await btn('MCP 연결').click()
  await btn('외부 도구').click()
  await p.getByLabel('MCP 서버 주소').fill('http://127.0.0.1:' + srv.address().port + '/mcp')
  await btn('서버 연결').click()
  await p.getByLabel('도구 입력').fill('{"beats":12}')
  assert.equal(calls, 0)
  await btn('입력 승인 및 실행').click()
  await p.getByText('beats=12').waitFor()
  await btn('미디어 검증 후 가져오기').click()
  await p.locator('.A1 .clip').nth(1).waitFor()
  assert.equal(calls, 1)
  console.log('PASS · MCP client discovery, confirmation and media import')
} catch (e) {
  console.log(await p.locator('.warning').allTextContents())
  throw e
} finally {
  await b.close()
  srv.closeAllConnections()
  srv.close()
}
