import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { build, preview } from 'vite'
import { chromium } from 'playwright'
const out = '.loop/evidence/' + (process.env.RUN || 'runtime-cache')
mkdirSync(out, { recursive: true })
// Hold an editor-only revision in memory. The working tree and the build
// served by the other browser tests must remain untouched.
const changed = await build({
  logLevel: 'error',
  build: { write: false },
  plugins: [
    {
      name: 'editor-revision',
      enforce: 'pre',
      transform(code, id) {
        if (id.replaceAll('\\', '/').endsWith('/src/main.tsx'))
          return code + '\nwindow.__framecutUpdated = true\n'
      },
    },
  ],
})
const files = (Array.isArray(changed) ? changed[0] : changed).output
const home = files.find((f) => f.fileName === 'index.html')
const runtime = files.find((f) => f.type === 'chunk' && f.name === 'react-runtime')
const entry = files.find((f) => f.type === 'chunk' && f.isEntry && f.name === 'index')
assert.ok(runtime && home && entry)
assert.ok(!runtime.moduleIds.some((id) => id.includes('/src/') && !id.includes('node_modules')))
const base = readFileSync('dist/index.html', 'utf8')
assert.ok(base.includes(runtime.fileName) && !base.includes(entry.fileName))
assert.equal(readFileSync('dist/' + runtime.fileName, 'utf8'), runtime.code)
let requests = 0
const srv = await preview({
  preview: { host: '127.0.0.1', port: 5191, strictPort: true },
  plugins: [
    {
      name: 'preview-update',
      configurePreviewServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.url === '/update.html') {
            res.setHeader('Content-Type', 'text/html; charset=utf-8')
            return res.end(home.source)
          }
          // Simulate a static host caching content-hashed JS.
          if (req.url === '/' + runtime.fileName || req.url === '/' + entry.fileName) {
            const framework = req.url === '/' + runtime.fileName
            if (framework) requests++
            res.setHeader('Cache-Control', 'public,max-age=31536000,immutable')
            res.setHeader('Content-Type', 'text/javascript; charset=utf-8')
            return res.end(framework ? runtime.code : entry.code)
          }
          next()
        })
      },
    },
  ],
})
let b
try {
  b = await chromium.launch({ channel: 'chrome' })
  const page = await b.newPage()
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  async function open(path) {
    await page.goto('http://127.0.0.1:5191/' + path)
    await page.waitForSelector('.stage canvas[data-frame]')
    return page.evaluate((file) => {
      const resources = performance.getEntriesByType('resource').filter((e) => e.name.endsWith('.js'))
      const match = resources.find((e) => e.name.endsWith('/' + file))
      return {
        changed: !!window.__framecutUpdated,
        body: match?.encodedBodySize,
        transfer: match?.transferSize,
        scripts: resources.length,
      }
    }, runtime.fileName)
  }
  const before = await open('')
  const after = await open('update.html')
  assert.equal(before.changed, false)
  assert.ok(before.body > 0 && before.transfer > 0)
  assert.equal(after.changed, true)
  assert.equal(after.transfer, 0)
  assert.equal(requests, 1)
  assert.deepEqual(errors, [])
  const result = { before, after, requests, bytes: Buffer.byteLength(runtime.code) }
  writeFileSync(out + '/runtime-cache.json', JSON.stringify(result, null, 2))
  console.log('PASS runtime-cache', result)
} finally {
  await b?.close()
  await srv.close()
}
