// Run after the complete test suite, report and ZIP generation for the same RUN.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { referenceLoudness } from './measure-output.mjs'

const run = process.argv[2]
if (!run || !/^[\w-]+$/.test(run)) throw Error('검사할 회차를 지정하세요.')
const root = resolve('.loop/evidence', run)
const files = mkdtempSync(join(tmpdir(), 'framecut-check-'))
const errors = []
let server
let reportServer
let browser
try {
  execFileSync('python3', ['-m', 'zipfile', '-e', join(root, 'Framecut-web.zip'), join(files, 'web')])
  execFileSync('python3', ['-m', 'zipfile', '-e', join(root, 'Framecut-report.zip'), join(files, 'report')])
  server = await preview({
    configFile: false,
    root: files,
    build: { outDir: 'web' },
    preview: { host: '127.0.0.1', port: 5198, strictPort: true, open: false },
  })
  reportServer = await preview({
    configFile: false,
    root: files,
    build: { outDir: 'report' },
    preview: { host: '127.0.0.1', port: 5197, strictPort: true, open: false },
  })
  browser = await chromium.launch({ channel: 'chrome' })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(12000)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.goto(pathToFileURL(join(files, 'report', 'performance.html')).href)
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
  if (suite.some((t) => t.name === 'pitch') && suite.some((t) => t.name === 'loudness')) {
    const cards = page.locator('#listen .listen')
    assert.equal(await cards.count(), 2)
    for (const [i, files] of [
      ['pitch-normal.wav', 'pitch-kept.wav'],
      ['loudness-before.wav', 'loudness-after.wav'],
    ].entries()) {
      const card = cards.nth(i)
      const player = card.locator('audio')
      for (const [j, file] of files.entries()) {
        const option = card.getByRole('button').nth(j)
        await option.click()
        assert.equal(await player.getAttribute('src'), file)
        assert.equal(await option.getAttribute('aria-pressed'), 'true')
        const selector = '[data-kind="' + (i ? 'master' : 'pitch') + '"] audio'
        await page.waitForFunction((sel) => document.querySelector(sel).readyState >= 1, selector)
        assert.equal(await player.evaluate((el) => el.duration), i ? 20 : 5)
        if (!j)
          await player.evaluate((el) => {
            el.currentTime = 2.13
          })
        else assert.ok(Math.abs((await player.evaluate((el) => el.currentTime)) - 2.13) < 0.02)
        assert.equal(await card.locator('path.front').count(), 1)
        assert.equal(
          await card.locator('strong').innerText(),
          await card.locator('path.front').getAttribute('data-label'),
        )
      }
    }
    await page.locator('#listen').screenshot({ path: join(root, 'listen.png') })
  }
  for (const [section, key] of [
    ['static-result', 'preview'],
    ['graded-result', 'grade-30'],
    ['dense-result', 'dense-timeline'],
  ]) {
    const path = join(files, 'report', key + '.json')
    const block = page.locator('#' + section)
    const measured = existsSync(join(root, key + '.json'))
    assert.equal(await block.count(), measured ? 1 : 0, key)
    if (!measured) continue
    assert.equal(await block.locator('a').getAttribute('href'), key + '.json')
    const data = JSON.parse(readFileSync(path, 'utf-8'))
    const metrics =
      key === 'dense-timeline'
        ? [data.fits, data.picks, data.across].map((t) => [
            t.gaps.length + '회',
            t.p50.toFixed(1) + 'ms',
            t.p95.toFixed(1) + 'ms',
            t.worst.toFixed(1) + 'ms',
          ])
        : data.results.map((t) => [
            t.drawn + '장',
            t.missed + '장',
            t.maxGap.toFixed(1) + 'ms',
            t.underruns + '회',
            t.seek.p95.toFixed(1) + 'ms',
          ])
    const rows = block.locator('tbody tr')
    assert.equal(metrics.length, 3)
    assert.equal(await rows.count(), metrics.length)
    for (const [i, values] of metrics.entries()) {
      assert.deepEqual((await rows.nth(i).locator('td').allTextContents()).slice(1), values)
    }
  }

  for (const task of [
    'paused',
    'stepping',
    'dense-markers',
    'startup',
    'live-mix',
    'mic-pacing',
    'audio-wait',
    'inspect-cache',
    'dense-selection',
    'mask-rate',
    'sequence-bin',
  ]) {
    const measurement = join(root, task + '-paired.json')
    const hasComparison = existsSync(measurement)
    assert.equal(await page.locator('#' + task + '-result').count(), hasComparison ? 1 : 0)
    if (hasComparison) {
      const source = readFileSync(measurement)
      assert.ok(source.equals(readFileSync(join(files, 'report', task + '-paired.json'))))
      const { sha, medians } = JSON.parse(source)
      const rows = page.locator('#' + task + '-result tbody tr')
      assert.equal(await rows.count(), 2)
      for (const [i, version] of ['baseline', 'current'].entries()) {
        const keys = ['live-mix', 'mic-pacing', 'audio-wait'].includes(task)
          ? ['opens', 'p50', 'p95', 'maxGap', 'missed', 'underruns']
          : task === 'sequence-bin'
            ? ['nodes', 'p50', 'p95', 'worst']
            : task === 'mask-rate'
              ? ['frames', 'calls', 'p50', 'p95', 'elapsed']
              : task === 'dense-selection'
                ? ['p50', 'p95', 'worst', 'linked']
                : task === 'inspect-cache'
                  ? ['visits', 'reads', 'p50', 'p95', 'display95']
                  : task === 'dense-markers'
                    ? ['groups', 'loadMs', 'p50', 'p95']
                    : task === 'startup'
                      ? ['firstUI', 'firstFrame', 'js']
                      : ['reads', 'p50', 'p95', 'input95']
        const values = keys.map((key) => {
          const value = medians.find((row) => row.key === key)[version]
          return ['linked', 'groups', 'nodes'].includes(key)
            ? value + '개'
            : key === 'js'
              ? value + 'B'
              : ['frames', 'missed'].includes(key)
                ? value + '장'
                : ['reads', 'calls', 'visits', 'opens', 'underruns'].includes(key)
                  ? value + '회'
                  : value.toFixed(1) + 'ms'
        })
        assert.deepEqual(await rows.nth(i).locator('td').allTextContents(), [sha[i].slice(0, 7), ...values])
      }
    }
  }
  const retained = join(files, 'report', 'retained-paired.json')
  const hasMemory = existsSync(join(root, 'retained-paired.json'))
  assert.equal(await page.locator('#retained-result').count(), hasMemory ? 1 : 0)
  if (hasMemory) {
    const source = readFileSync(join(root, 'retained-paired.json'))
    assert.ok(source.equals(readFileSync(retained)))
    const { sha, medians } = JSON.parse(source)
    const rows = page.locator('#retained-result tbody tr')
    assert.equal(await rows.count(), 2)
    for (const [i, key] of ['baseline', 'current'].entries()) {
      const values = medians.map((row) =>
        row.key === 'late' || row.key === 'early'
          ? (row[key] / 2 ** 20).toFixed(1) + 'MiB'
          : String(row[key]),
      )
      assert.deepEqual(await rows.nth(i).locator('td').allTextContents(), [sha[i].slice(0, 7), ...values])
    }
  }
  if (await page.locator('#comparison').count()) {
    const delta = JSON.parse(readFileSync(join(root, 'comparison.json'), 'utf-8'))
    assert.equal(await page.locator('#comparison tbody tr').count(), delta.rows.length)
    if (delta.comparable) assert.equal(await page.locator('#comparison .alert').count(), delta.review.length)
    else assert.match(await page.locator('#comparison').innerText(), /보류/)
  }
  // Cross-origin canvas reads are not portable across file:// URLs. Check
  // pixel data from the same extracted files over loopback.
  await page.goto('http://127.0.0.1:5197/performance.html')
  assert.equal(await page.locator('.tests .ok').count(), suite.length)
  const links = await page.locator('a').evaluateAll((nodes) => nodes.map((n) => n.getAttribute('href')))
  for (const [task, names] of Object.entries({
    tour: ['Dolomiti.mp4', 'Dolomiti.framecut'],
    showcase: ['showcase.mp4', 'portrait.mp4'],
    m1: ['m1.mp4'],
  })) {
    for (const name of names)
      assert.equal(
        links.includes(name),
        suite.some((t) => t.name === task && t.status === 0),
        name,
      )
  }
  for (const file of links) {
    assert.match(file, /^[\w.-]+$/)
    const res = await fetch('http://127.0.0.1:5197/' + file, { method: 'HEAD' })
    assert.ok(res.ok && !res.headers.get('content-type')?.includes('text/html'), file)
  }
  if (suite.some((t) => t.name === 'zone')) {
    const element = page.locator('#zone')
    const seeked = async (time) =>
      page.waitForFunction((t) => {
        const v = document.querySelector('#zone')
        return (
          v.readyState >= 2 &&
          !v.seeking &&
          v.getVideoPlaybackQuality().totalVideoFrames > 0 &&
          Math.abs(v.currentTime - t) < 0.02
        )
      }, time)
    await seeked(2.5)
    await page.locator('#jump-zone').click()
    for (const mode of ['lift', 'ripple', 'lift']) {
      const tab = page.locator('[data-zone="' + mode + '"]')
      await tab.click()
      await seeked(4)
      assert.equal(await tab.getAttribute('aria-pressed'), 'true')
      assert.equal(await element.getAttribute('src'), 'zone-' + mode + '.mp4')
      const green = await element.evaluate((v) => {
        const c = document.createElement('canvas')
        const ctx = c.getContext('2d')
        ctx.drawImage(v, 0, 0, c.width, c.height)
        return ctx.getImageData(150, 96, 1, 1).data[1]
      })
      assert.ok(mode === 'lift' ? green < 24 : green > 60, '4초 지점 확인 실패 ' + mode + ' / ' + green)
    }
  }
  const full = JSON.parse(readFileSync(join(files, 'report', 'full.json'), 'utf-8'))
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
  if (suite.some((t) => t.name === 'health')) {
    await press('재생 상태')
    const report = page.locator('#playback-report')
    await report.waitFor()
    const readCount = async (key) =>
      Number((await report.locator('[data-stat="' + key + '"]').innerText()).replaceAll(',', ''))
    assert.equal((await readCount('drawn')) + (await readCount('missed')), frame + 1)
    await page.keyboard.press('Escape')
    await report.waitFor({ state: 'hidden' })
  }
  const exportsChecked = []
  if (suite.some((t) => t.name === 'postflight')) {
    for (const ext of ['wav', 'mp4']) {
      await press('내보내기')
      if (ext === 'wav') await press('WAV 오디오')
      const option = page.getByLabel('출력 후 음량 검수')
      assert.ok(!(await option.isChecked()))
      await option.check()
      const target = join(files, 'dolomiti.' + ext)
      const job = page.waitForEvent('download', { timeout: 95000 })
      await press(ext.toUpperCase() + '로 저장')
      await (await job).saveAs(target)
      const value = async (key) =>
        parseFloat((await page.locator('[data-output="' + key + '"]').innerText()).replace('−', '-'))
      const measured = { integrated: await value('integrated'), peak: await value('peak') }
      const ff = referenceLoudness(target)
      const samples = Number(await page.locator('[data-samples]').getAttribute('data-samples'))
      const summary = { ext, measured, ff, samples }
      console.log('Dolomiti', summary)
      assert.ok(Math.abs(measured.integrated - ff.integrated) <= 0.11, JSON.stringify(summary))
      assert.ok(Math.abs(measured.peak - ff.peak) <= 0.25, JSON.stringify(summary))
      assert.ok(samples >= 30 * 48000 && samples <= 30.08 * 48000)
      await page.locator('dialog').screenshot({ path: join(root, 'review-' + ext + '.png') })
      await press('편집기로 돌아가기')
      exportsChecked.push(summary)
    }
  }
  let musicCuts
  if (suite.some((t) => t.name === 'montage-preview')) {
    for (const name of ['Altitude.mp4', 'Altitude.framecut', 'montage-preview.json']) {
      assert.ok(links.includes(name))
      assert.ok(readFileSync(join(files, 'report', name)).equals(readFileSync(join(root, name))))
    }
    const { summary } = JSON.parse(readFileSync(join(files, 'report', 'montage-preview.json'), 'utf8'))
    assert.equal(summary.frames, 960)
    assert.ok(
      summary.worst < 6 && summary.windows.length === 5 && summary.windows.every((w) => w.correlation > 0.97),
    )
    await page.getByTestId('archive').setInputFiles(join(files, 'report', 'Altitude.framecut'))
    const cuts = page.locator('.V1 .clip')
    await cuts.nth(7).waitFor({ timeout: 30000 })
    await page.locator('.saved[title="저장됨"]').waitFor()
    musicCuts = await cuts.evaluateAll((ns) => ns.map((n) => Number(n.dataset.start)).sort((a, b) => a - b))
    assert.deepEqual(musicCuts, summary.starts)
    assert.equal(await page.locator('.marker').count(), 8)
  }
  let studioCuts
  if (suite.some((t) => t.name === 'studio')) {
    for (const name of ['Studio.mp4', 'Studio.framecut']) {
      assert.ok(links.includes(name))
      assert.ok(readFileSync(join(files, 'report', name)).equals(readFileSync(join(root, name))))
    }
    await page.getByTestId('archive').setInputFiles(join(files, 'report', 'Studio.framecut'))
    const entry = page.locator('.V1 .clip[data-sequence]')
    await entry.waitFor()
    await page.locator('.saved[title="저장됨"]').waitFor()
    assert.equal(await page.locator('.T1 .clip.muted').count(), 2)
    assert.equal(await page.locator('.T2 .clip:not(.muted)').count(), 2)
    await entry.dblclick()
    await page.getByRole('button', { name: '상위 시퀀스로', exact: true }).waitFor()
    studioCuts = await page.locator('.V1 .clip').count()
    assert.equal(studioCuts, 5)
    await press('상위 시퀀스로')
    await entry.waitFor()
  }
  assert.deepEqual(remote, [])
  assert.deepEqual(errors, [])
  const result = {
    run,
    reportSeries: full.results.length,
    reportLinks: links.length,
    exportsChecked,
    passed: suite.length,
    staticProject: 'Dolomiti',
    studioCuts,
    musicCuts,
    frame,
    remote,
    errors,
  }
  writeFileSync(join(root, 'release.json'), JSON.stringify(result, null, 2))
  console.log(result)
} finally {
  await browser?.close()
  await server?.close()
  await reportServer?.close()
  rmSync(files, { recursive: true, force: true })
}
