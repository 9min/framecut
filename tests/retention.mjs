// Run separately from latency tests. CDP garbage collection deliberately
// interrupts a page and would invalidate a playback or interaction measurement.
import { chromium } from 'playwright'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir, cpus } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { preview } from 'vite'
import assert from 'node:assert/strict'

const seeks = process.argv.includes('--seeks')
const run = process.env.RUN
const base = process.env.BASE_RUN
const previous = process.env.PREVIOUS_WEB
const ids = [base, previous || run]
if (!run || ids.some((n) => !n || !/^[\w-]+$/.test(n)) || ids[0] === ids[1] || !/^[\w-]+$/.test(run))
  throw Error('서로 다른 BASE_RUN과 RUN을 지정하세요.')
const root = resolve('.loop/evidence', run)
mkdirSync(root, { recursive: true })
const scratch = mkdtempSync(join(tmpdir(), 'framecut-retention-'))
const servers = []
let browser
const samples = []
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]
const driver = seeks ? await import('./preview-fixture.mjs') : null
const fixture = await driver?.sequenceBackup()
async function trial(index) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const cdp = await page.context().newCDPSession(page)
  const url = 'http://127.0.0.1:' + (5191 + index)
  await page.route(/^https?:/, (route) =>
    new URL(route.request().url()).origin === url ? route.continue() : route.abort(),
  )
  await page.goto(url)
  await page.waitForSelector('.stage canvas[data-frame]')
  if (seeks) {
    const { measureSeek } = await import('./seek-driver.mjs')
    await driver.loadSequence(page, fixture)
    await page.evaluate(() => document.fonts.ready)
    await page.keyboard.press('Home')
    await page.waitForFunction(() => document.querySelector('canvas').dataset.frame === '0')
    const times = await measureSeek(page, 1800, 50)
    const sorted = times.toSorted((a, b) => a - b)
    assert.deepEqual(errors, [])
    const result = { id: ids[index], p50: sorted[24], p95: sorted[47], p99: sorted[49], times }
    samples.push(result)
    console.log(result.id, result.p50, result.p95, result.p99)
    await page.close()
    return
  }
  await page.evaluate(() => document.fonts.ready)
  const clips = page.locator('.V1 .clip')
  assert.equal(await clips.count(), 6)
  const readings = []
  const settle = async () => {
    await page.keyboard.press('Home')
    await page.waitForSelector('.stage canvas[data-frame="0"]')
    await page.waitForTimeout(180)
    await cdp.send('HeapProfiler.collectGarbage')
    const { usedSize, embedderHeapUsedSize, backingStorageSize } = await cdp.send('Runtime.getHeapUsage')
    const { nodes, jsEventListeners, documents } = await cdp.send('Memory.getDOMCounters')
    return { usedSize, embedderHeapUsedSize, backingStorageSize, nodes, jsEventListeners, documents }
  }
  try {
    // Make each round finish on the same clip, the same frame and a paused clock.
    for (let cycle = 0; cycle < 8; cycle++) {
      for (const i of [5, 2, 4, 1, 3, 0]) {
        const clip = clips.nth(i)
        await clip.click()
        await clip.evaluate((e) => {
          if (!e.classList.contains('selected')) throw Error('클립 선택 실패')
        })
        await page.waitForFunction(() => {
          const tc = document.querySelector('[aria-label="재생 위치"]')?.textContent
          if (!tc) return false
          const [h, m, s, f] = tc.split(':').map(Number)
          return (
            Number(document.querySelector('.stage canvas').dataset.frame) === f + 30 * (s + 60 * (m + 60 * h))
          )
        })
      }
      await page.keyboard.press('Home')
      await page.waitForSelector('.stage canvas[data-frame="0"]')
      await page.keyboard.press('l')
      await page.waitForFunction(() => Number(document.querySelector('.stage canvas').dataset.frame) >= 10)
      await page.keyboard.press('k')
      const snapshot = await settle()
      if (cycle >= 2) readings.push(snapshot)
    }
    assert.deepEqual(errors, [])
    const early = median(readings.slice(0, 3).map((x) => x.usedSize))
    const late = median(readings.slice(3).map((x) => x.usedSize))
    const result = { id: ids[index], early, late, growth: 100 * (late / early - 1), readings }
    samples.push(result)
    console.log(
      ids[index],
      early,
      late,
      'growth',
      result.growth.toFixed(2) + '%',
      'nodes',
      readings[0].nodes,
      readings.at(-1).nodes,
    )
  } finally {
    await page.close()
  }
}
try {
  for (const [index, id] of ids.entries()) {
    const zipped = !index || !!previous
    const dir = zipped ? join(scratch, String(index)) : resolve('dist')
    if (zipped)
      execFileSync('python3', ['-m', 'zipfile', '-e', resolve('.loop/evidence', id, 'Framecut-web.zip'), dir])
    servers.push(
      await preview({
        root: dirname(dir),
        configFile: false,
        build: { outDir: basename(dir) },
        preview: { host: '127.0.0.1', port: 5191 + index, strictPort: true, open: false },
      }),
    )
  }
  browser = await chromium.launch({ channel: 'chrome' })
  for (const i of [0, 1, 1, 0, 0, 1]) await trial(i)
  if (seeks) {
    const results = ids.map((id) => {
      const group = samples.filter((r) => r.id === id)
      return {
        id,
        ...Object.fromEntries(['p50', 'p95', 'p99'].map((k) => [k, median(group.map((r) => r[k]))])),
      }
    })
    writeFileSync(
      join(root, 'seeks-' + ids.join('-') + '.json'),
      JSON.stringify({ ids, cpu: cpus()[0].model, chrome: browser.version(), results, samples }, null, 2),
    )
    console.table(results)
  } else {
    const results = ids.map((id) => {
      const group = samples.filter((r) => r.id === id)
      return {
        id,
        early: median(group.map((r) => r.early)),
        late: median(group.map((r) => r.late)),
        growth: median(group.map((r) => r.growth)),
      }
    })
    const change = 100 * (results[1].late / results[0].late - 1)
    const report = {
      ids,
      cpu: cpus()[0].model,
      chrome: browser.version(),
      warmup: 2,
      cycles: 6,
      results,
      change,
      samples,
    }
    writeFileSync(join(root, 'retention-' + ids.join('-') + '.json'), JSON.stringify(report, null, 2))
    console.log(results, 'post-GC change', change.toFixed(2) + '%')
    if (change >= 10 || results[1].growth >= 10) console.warn('메모리 증가를 추가 조사하세요.')
  }
} finally {
  await browser?.close()
  for (const s of servers) await s.close()
  rmSync(scratch, { recursive: true, force: true })
}
