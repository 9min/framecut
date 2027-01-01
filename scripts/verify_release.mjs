// Run after the complete test suite, report and ZIP generation for the same RUN.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'

const run = process.argv[2]
if (!run || !/^[\w-]+$/.test(run)) throw Error('검사할 회차를 지정하세요.')
const root = resolve('.loop/evidence', run)
const files = mkdtempSync(join(tmpdir(), 'framecut-check-'))
const errors = []
let server
let browser
try {
  execFileSync('python3', ['-m', 'zipfile', '-e', join(root, 'Framecut-web.zip'), join(files, 'web')])
  server = await preview({
    configFile: false,
    root: files,
    build: { outDir: 'web' },
    preview: { host: '127.0.0.1', port: 5198, strictPort: true, open: false },
  })
  browser = await chromium.launch({ channel: 'chrome' })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(12000)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.goto(pathToFileURL(join(root, 'performance.html')).href)
  const suite = JSON.parse(readFileSync(join(root, 'suite.json'), 'utf-8'))
  assert.equal(await page.locator('.tests .ok').count(), suite.length)
  if (suite.some((t) => t.name === 'duck')) {
    const audio = page.locator('#sample')
    for (const [i, file] of ['volume.mp4', 'bed.wav', 'duck.wav'].entries()) {
      const option = page.locator('[data-audio]').nth(i)
      await option.click()
      assert.equal(await option.getAttribute('aria-pressed'), 'true')
      assert.equal(await audio.getAttribute('src'), file)
      await page.waitForFunction(() => document.getElementById('sample')?.readyState >= 1)
      assert.equal(await page.locator('#sound-plot circle').count(), 10)
      if (i === 0)
        await audio.evaluate((el) => {
          el.currentTime = 1.25
        })
      else assert.ok(Math.abs((await audio.evaluate((el) => el.currentTime)) - 1.25) < 0.05)
    }
  }
  const full = JSON.parse(readFileSync(join(root, 'full.json'), 'utf-8'))
  assert.equal(full.results.length, 3)
  for (const [index, result] of full.results.entries()) {
    const option = page.locator('button[data-run]').nth(index)
    await option.click()
    assert.equal(await option.getAttribute('aria-pressed'), 'true')
    assert.ok((await page.locator('#summary').innerText()).includes(result.maxGap.toFixed(1) + 'ms'))
    assert.equal(await page.locator('#plot polyline').count(), 1)
  }
  await page.screenshot({ path: join(root, 'report.png'), fullPage: true })
  const url = 'http://127.0.0.1:5198'
  const remote = []
  await page.route(/^https?:/, async (route) => {
    if (new URL(route.request().url()).origin === url) await route.continue()
    else {
      remote.push(new URL(route.request().url()).origin)
      await route.abort()
    }
  })
  await page.goto(url)
  await page.waitForSelector('.stage canvas[data-frame]')
  await page.getByTestId('archive').setInputFiles(join(root, 'Dolomiti.framecut'))
  await page.getByRole('button', { name: '클립 D O L O M I T I', exact: true }).waitFor()
  await page.locator('.saved[title="저장됨"]').waitFor()
  await page.reload()
  await page.waitForSelector('.stage canvas[data-frame]')
  assert.equal(await page.locator('.T1 .clip').count(), 4)
  const press = (name) => page.getByRole('button', { name, exact: true }).click()
  await page.keyboard.press('Home')
  await page.waitForSelector('.stage canvas[data-frame="0"]')
  await press('재생')
  await page.waitForFunction(() => Number(document.querySelector('.stage canvas').dataset.frame) >= 35)
  await press('일시 정지')
  const frame = Number(await page.locator('.stage canvas').getAttribute('data-frame'))
  assert.ok(frame >= 35)
  assert.deepEqual(remote, [])
  assert.deepEqual(errors, [])
  const result = {
    run,
    reportSeries: full.results.length,
    passed: suite.length,
    staticProject: 'Dolomiti',
    frame,
    remote,
    errors,
  }
  writeFileSync(join(root, 'release.json'), JSON.stringify(result, null, 2))
  console.log(result)
} finally {
  await browser?.close()
  await server?.close()
  rmSync(files, { recursive: true, force: true })
}
