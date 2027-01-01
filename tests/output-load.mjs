// Instrument the dev entrypoint in the isolated Playwright page. This hook never ships to users.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright'
const folder = '.loop/evidence/' + (process.env.RUN || 'local')
mkdirSync(folder, { recursive: true })
const b = await chromium.launch({ channel: 'chrome' })
try {
  const page = await b.newPage({ viewport: { width: 1440, height: 900 } })
  await page.route(/\/src\/main\.tsx(?:\?.*)?$/, async (route) => {
    const response = await route.fetch()
    const source = await response.text()
    const body = source.replace(
      /function App\(\{\s*s\s*\}\)\s*\{/,
      (m) => m + 'window.appCalls=(window.appCalls||0)+1;',
    )
    await route.fulfill({ response, body })
  })
  const port = process.env.FRAMECUT_RECHECK === '1' ? 5194 : 5180
  await page.goto('http://127.0.0.1:' + port)
  await page.waitForSelector('.stage canvas[data-frame]')
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  await click('프로젝트 메뉴')
  await click('새 프로젝트')
  await page.locator('input[type=file][multiple]').setInputFiles(['.loop/media/A.mp4', '.loop/media/B.mp4'])
  await page.locator('.V1 .clip').nth(1).waitFor()
  await page.locator('.saved[title="저장됨"]').waitFor()
  await click('내보내기')
  await page.getByRole('button', { name: 'MP4로 저장', exact: true }).waitFor()
  const count = () => page.evaluate(() => window.appCalls)
  const initial = await count()
  assert.ok(initial > 0, '편집기 호출 계측 실패')
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Performance.enable')
  const metrics = async () =>
    Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]))
  const before = await metrics()
  const dl = page.waitForEvent('download', { timeout: 60000 })
  const start = performance.now()
  await click('MP4로 저장')
  const download = await dl
  await page.locator('dialog').waitFor({ state: 'hidden' })
  const result = { elapsed: performance.now() - start, appCalls: (await count()) - initial }
  const after = await metrics()
  for (const key of ['TaskDuration', 'ScriptDuration', 'LayoutDuration', 'RecalcStyleDuration'])
    result[key] = (after[key] - before[key]) * 1000
  const file = await download.path()
  const frames = +execFileSync('ffprobe', [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-show_entries',
    'stream=nb_frames',
    '-of',
    'csv=p=0',
    file,
  ])
  assert.equal(frames, 600)
  writeFileSync(folder + '/output-load.json', JSON.stringify({ ...result, frames }, null, 2))
  console.log('PASS output-load', result)
} finally {
  await b.close()
}
