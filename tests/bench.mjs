import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { cpus, totalmem, release } from 'node:os'
import assert from 'node:assert/strict'
const whole = process.argv.includes('--full')
const run = process.env.RUN || '002'
const folder = '.loop/evidence/' + run
mkdirSync(folder, { recursive: true })
const { createServer } = await import('vite')
const server = await createServer({
  cacheDir: 'node_modules/.bench-vite',
  server: { hmr: false, watch: null, host: '127.0.0.1', port: 5194, strictPort: true },
  optimizeDeps: {
    noDiscovery: true,
    include: [
      'react',
      'react-dom/client',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
      'idb',
      'lucide-react',
      'mediabunny',
    ],
  },
})
await server.listen()
const b = await chromium.launch({ channel: 'chrome', headless: true })
const stats = {
  type: whole ? '2×1080p30 · 60s' : 'travel demo · 7s',
  cpu: cpus()[0].model,
  ram: totalmem(),
  platform: release(),
  chrome: b.version(),
  mode: 'headless, foreground, canvas submission estimate',
  results: [],
}
const pct = (arr, p) => [...arr].sort((a, b) => a - b)[Math.ceil(arr.length * p) - 1]
try {
  for (let n = 0; n < 3; n++) {
    const page = await b.newPage({ viewport: { width: 1440, height: 900 } })
    page.on('pageerror', (e) => console.error(e))
    await page.goto('http://127.0.0.1:5194')
    await page.locator('canvas[data-frame]').waitFor()
    if (whole) {
      await page.setInputFiles('input[type=file][multiple]', ['.loop/media/A.mp4', '.loop/media/B.mp4'])
      await page.locator('[aria-label="클립 B.mp4"]').waitFor()
      await page.waitForSelector('.saved[title="저장됨"]')
      await page.evaluate(async () => {
        const { restore, save } = await import('/src/store.ts')
        const { clip } = await import('/src/model.ts')
        const { project: p, revision } = await restore()
        const [a, b] = p.assets.slice(-2)
        p.clips = []
        for (let i = 0; i < 12; i++) {
          const f = i * 150
          p.clips.push(
            { ...clip(i % 2 ? a : b, f), len: 150, offset: (i * 7) % 150 },
            { ...clip(i % 2 ? b : a, f, 'V2'), len: 150, scale: 30, x: 25, y: 25, gain: -9 },
          )
        }
        p.clips.push({ ...clip(undefined, 0), text: '브라우저 편집 시험', len: 1800 })
        await save({ project: p, revision: revision + 1, selection: p.clips[0].id, head: 0 }, {})
      })
      await page.reload()
      await page.locator('canvas[data-frame]').waitFor()
      await page.selectOption('[aria-label="미리보기 해상도"]', '1080')
    }
    await page.evaluate(() => document.fonts.ready)
    await page.keyboard.press('Home')
    await page.waitForFunction(() => document.querySelector('canvas').dataset.frame === '0')
    const frames = whole ? 1800 : 900,
      sampleCount = whole ? 50 : 14
    const measure = await page.evaluate(
      async ({ frames, sampleCount }) => {
        const canvas = document.querySelector('canvas')
        const seek = []
        let seed = 337,
          prior = 0
        for (let i = 0; i < sampleCount; i++) {
          seed = (seed * 16807) % 2147483647
          let f = Math.floor((seed / 2147483647) * frames)
          if (f === prior) f = (f + 1) % frames
          const button = document.querySelector('button[aria-label="재생 위치"]')
          button.click()
          await new Promise((r) => requestAnimationFrame(r))
          const input = document.querySelector('input[aria-label="재생 위치"]')
          const when = performance.now()
          input.value = String(f / 30)
          input.blur()
          while (canvas.dataset.frame !== String(f)) {
            if (performance.now() - when > 1500)
              throw Error('seek failed at ' + f + ' got ' + canvas.dataset.frame)
            await new Promise((r) => requestAnimationFrame(r))
          }
          seek.push(performance.now() - when)
          prior = f
        }
        return seek
      },
      { frames, sampleCount },
    )
    await page.keyboard.press('Home')
    await page.waitForFunction(() => document.querySelector('canvas').dataset.frame === '0')
    await page.getByRole('button', { name: '재생', exact: true }).click()
    if (whole) await page.locator('button[aria-label="재생"]').waitFor({ timeout: 72000 })
    else {
      await page.waitForTimeout(7100)
      await page.getByRole('button', { name: '일시 정지', exact: true }).click()
    }
    const values = await page.evaluate(() => ({
      stats: window.__fcStats(),
      hardware: navigator.hardwareConcurrency,
      jsHeap: performance.memory?.usedJSHeapSize,
    }))
    const { frames: gaps, drawn, missed, maxGap, starved, underruns } = values.stats
    const entry = {
      n: n + 1,
      drawn,
      missed,
      missRate: missed / (drawn + missed),
      maxGap,
      starved,
      underruns,
      jsHeap: values.jsHeap,
      seek: {
        n: measure.length,
        first: measure[0],
        p50: pct(measure, 0.5),
        p95: pct(measure, 0.95),
        p99: pct(measure, 0.99),
      },
      drawGaps: { p50: pct(gaps, 0.5), p95: pct(gaps, 0.95), p99: pct(gaps, 0.99) },
      measure,
      gaps,
    }
    console.log(JSON.stringify({ ...entry, gaps: undefined, measure: undefined }))
    assert.ok(drawn > 100)
    stats.results.push(entry)
    writeFileSync(folder + '/' + (whole ? 'full' : 'smoke') + '.json', JSON.stringify(stats, null, 2))
    await page.close()
  }
  if (whole) {
    const checks = stats.results.map((r) => ({
      trial: r.n,
      frames: r.drawn + r.missed === 1800,
      submitted: r.missRate <= 0.005,
      noStall: r.maxGap < 100,
      audio: r.underruns === 0,
      seek: r.seek.n === 50 && r.seek.p95 <= 120,
    }))
    writeFileSync(folder + '/checks.json', JSON.stringify(checks, null, 2))
    for (const { trial, ...tests } of checks)
      for (const [name, ok] of Object.entries(tests))
        assert.ok(ok, 'trial ' + trial + ' missed ' + name + ' budget')
  }
} finally {
  await b.close()
  await server.close()
}
