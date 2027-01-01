import { measureSeek } from './seek-driver.mjs'
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { cpus, totalmem, release } from 'node:os'
import assert from 'node:assert/strict'
const trial = process.argv.includes('--single-trial')
const packaged = process.argv.includes('--preview')
const sixty = process.argv.includes('--sixty')
if (sixty && !packaged) throw Error('60fps 측정은 정적 빌드에서 실행하세요.')
const rate = sixty ? 60 : 30
const whole = packaged || process.argv.includes('--full')
const run = process.env.RUN || '002'
const folder = '.loop/evidence/' + run
mkdirSync(folder, { recursive: true })
const { createServer, preview } = await import('vite')
const driver = packaged ? await import('./preview-fixture.mjs') : null
const fixture = await driver?.sequenceBackup(rate)
const server = packaged
  ? await preview({ preview: { host: '127.0.0.1', port: 5194, strictPort: true } })
  : await createServer({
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
if (!packaged) await server.listen()
const b = await chromium.launch({ channel: 'chrome', headless: true })
const stats = {
  type: whole ? '2×1080p' + rate + ' · 60s' : 'travel demo · 7s',
  cpu: cpus()[0].model,
  ram: totalmem(),
  platform: release(),
  chrome: b.version(),
  mode: packaged
    ? 'static build, headless, foreground, editor playback panel'
    : 'headless, foreground, canvas submission estimate',
  results: [],
}
const pct = (arr, p) => [...arr].sort((a, b) => a - b)[Math.ceil(arr.length * p) - 1]
try {
  for (let n = 0; n < (trial ? 1 : 3); n++) {
    const page = await b.newPage({ viewport: { width: 1440, height: 900 } })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto('http://127.0.0.1:5194')
    await page.locator('canvas[data-frame]').waitFor()
    if (packaged) await driver.loadSequence(page, fixture)
    else if (whole) {
      await page.setInputFiles('input[type=file][multiple]', ['.loop/media/A.mp4', '.loop/media/B.mp4'])
      await page.locator('[aria-label="클립 B.mp4"]').waitFor()
      await page.waitForSelector('.saved[title="저장됨"]')
      await page.evaluate(async () => {
        const { restore, save } = await import('/src/store.ts')
        const { clip } = await import('/src/model.ts')
        const { project: p, revision } = await restore()
        const { fillSequence } = await import('/tests/bench-sequence.mjs')
        fillSequence(p, clip)
        await save({ project: p, revision: revision + 1, selection: p.clips[0].id, head: 0 }, {})
      })
      await page.reload()
      await page.locator('canvas[data-frame]').waitFor()
      await page.selectOption('[aria-label="미리보기 해상도"]', '1080')
    }
    await page.evaluate(() => document.fonts.ready)
    await page.keyboard.press('Home')
    await page.waitForFunction(() => document.querySelector('canvas').dataset.frame === '0')
    if (sixty) {
      await page.keyboard.press('Shift+p')
      await page.getByRole('button', { name: '재생 상태', exact: true }).click()
      assert.equal(
        await page.getByRole('button', { name: '미리보기 60fps', exact: true }).getAttribute('aria-pressed'),
        'true',
      )
      await page.getByRole('button', { name: '재생 상태 닫기', exact: true }).click()
    }
    const frames = whole ? 1800 : 900,
      sampleCount = whole ? 50 : 14
    const measure = await measureSeek(page, frames, sampleCount)
    await page.keyboard.press('Home')
    await page.waitForFunction(() => document.querySelector('canvas').dataset.frame === '0')
    await page.getByRole('button', { name: '재생', exact: true }).click()
    if (whole) await page.locator('button[aria-label="재생"]').waitFor({ timeout: 72000 })
    else {
      await page.waitForTimeout(7100)
      await page.getByRole('button', { name: '일시 정지', exact: true }).click()
    }
    const values = packaged
      ? await driver.readPlayback(page, folder + (sixty ? '/sixty-' : '/preview-') + (n + 1) + '.png', rate)
      : await page.evaluate(() => ({
          stats: window.__fcStats(),
          hardware: navigator.hardwareConcurrency,
          jsHeap: performance.memory?.usedJSHeapSize,
        }))
    assert.deepEqual(errors, [])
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
      drawGaps: gaps && { p50: pct(gaps, 0.5), p95: pct(gaps, 0.95), p99: pct(gaps, 0.99) },
      measure,
      gaps,
    }
    console.log(JSON.stringify({ ...entry, gaps: undefined, measure: undefined }))
    assert.ok(drawn > 100)
    stats.results.push(entry)
    writeFileSync(
      folder +
        '/' +
        (sixty
          ? trial
            ? 'sixty-trial'
            : 'sixty'
          : trial
            ? 'trial'
            : packaged
              ? 'preview'
              : whole
                ? 'full'
                : 'smoke') +
        '.json',
      JSON.stringify(stats, null, 2),
    )
    await page.close()
  }
  if (whole) {
    const checks = stats.results.map((r) => ({
      trial: r.n,
      frames: r.drawn + r.missed === 60 * rate,
      submitted: r.missRate <= 0.005,
      noStall: r.maxGap < 100,
      audio: r.underruns === 0,
      seek: r.seek.n === 50 && r.seek.p95 <= 120,
    }))
    writeFileSync(
      folder +
        (sixty
          ? trial
            ? '/sixty-trial-checks.json'
            : '/sixty-checks.json'
          : trial
            ? '/trial-checks.json'
            : packaged
              ? '/preview-checks.json'
              : '/checks.json'),
      JSON.stringify(checks, null, 2),
    )
    for (const { trial, ...tests } of checks)
      for (const [name, ok] of Object.entries(tests))
        assert.ok(ok, 'trial ' + trial + ' missed ' + name + ' budget')
  }
  if (trial && !packaged && process.env.FRAMECUT_RECHECK === '1') {
    await b.close()
    await import('./live.mjs')
  }
} finally {
  if (b.isConnected()) await b.close()
  await server.close()
}
