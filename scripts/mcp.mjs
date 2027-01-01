import { McpServer } from '@modelcontextprotocol/server'
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio'
import { WebSocketServer } from 'ws'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { z } from 'zod'
import { schemas, hints } from '../src/commands.ts'
const server = new McpServer({ name: 'framecut', version: '0.1.0' })
const relay = new WebSocketServer({
  host: '127.0.0.1',
  port: 0,
  maxPayload: 2 * 1024 * 1024,
  perMessageDeflate: false,
  verifyClient: ({ origin }) => origin === 'http://127.0.0.1:5180',
})
await once(relay, 'listening')
let editor, secret, expires
const waiting = new Map()
relay.on('connection', (socket) => {
  const timeout = setTimeout(() => socket.close(), 4000)
  socket.on('error', () => socket.terminate())
  socket.once('message', (buf) => {
    if (!secret || Date.now() >= expires || editor || buf.toString() !== secret) return socket.close(1008)
    clearTimeout(timeout)
    secret = null
    editor = socket
    socket.send(JSON.stringify({ kind: 'paired' }))
    socket.on('message', (buf) => {
      let m
      try {
        m = JSON.parse(buf.toString())
      } catch {
        return socket.close(1008)
      }
      waiting.get(m?.id)?.(m)
    })
    socket.on('close', () => {
      if (editor === socket) editor = null
      for (const cb of waiting.values()) cb({ error: '편집기 연결이 끊어졌습니다.' })
    })
  })
})
const result = (data, isError = false) => ({
  content: [{ type: 'text', text: JSON.stringify(data) }],
  isError,
})
server.registerTool(
  'editor_pair',
  {
    description:
      'Request a single-use 5-minute connection code. Have the user paste it in Framecut > MCP 연결. Never put the code in a URL.',
    inputSchema: z.object({}),
  },
  async () => {
    if (editor) return result({ connected: true })
    secret = randomBytes(20).toString('hex')
    expires = Date.now() + 300000
    return result({ code: relay.address().port + '.' + secret, expiresInSeconds: 300 })
  },
)
for (const [name, schema] of Object.entries(schemas)) {
  server.registerTool(name, { description: hints[name], inputSchema: schema }, async (args) => {
    if (!editor) return result({ error: 'Call editor_pair and connect an editor tab first.' }, true)
    const id = randomUUID()
    return await new Promise((resolve) => {
      const settle = (m) => {
        clearTimeout(timer)
        waiting.delete(id)
        resolve(result(m.error ? { error: m.error } : m.data, !!m.error))
      }
      const timer = setTimeout(
        () => settle({ error: '편집 요청이 만료되었습니다. 상태를 다시 확인하세요.' }),
        50000,
      )
      waiting.set(id, settle)
      editor.send(JSON.stringify({ name, args, id }))
    })
  })
}
process.stdin.once('end', () => {
  for (const c of relay.clients) c.terminate()
  relay.close()
})
await server.connect(new StdioServerTransport())
