import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const folder = '.loop/evidence/' + (process.env.RUN || 'dense')
mkdirSync(folder, { recursive: true })
const recheck = process.env.FRAMECUT_RECHECK === '1'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(recheck ? 'http://127.0.0.1:5194' : 'http://127.0.0.1:5180')
  await page.waitForSelector('canvas[data-frame]')
  await page.evaluate(async () => {
    const { initial, save } = await import('/src/store.ts')
    const { clip, edit } = await import('/src/model.ts')
    const s = initial()
    const p = s.project
    p.assets = p.assets.slice(0, 2)
    p.clips = [clip(p.assets[0], 0)]
    s.project = edit(p, {
      type: 'multicam',
      id: p.clips[0].id,
      angles: p.assets.map((a) => ({ id: a.id, delta: 0 })),
      cuts: Array.from({ length: 240 }, (_, frame) => ({ frame, camera: 1 + (frame % 2) })),
    })
    s.head = 0
    s.selection = s.project.clips[0].id
    s.revision = 1
    await save(s, {})
  })
  await page.reload()
  await page.waitForSelector('canvas[data-frame="0"]')
  await page.evaluate(async () => {
    const { Monitor } = await import(
      performance.getEntriesByType('resource').find((r) => new URL(r.name).pathname === '/src/playback.ts')
        .name
    )
    const start = Monitor.prototype.play
    Monitor.prototype.play = function (...args) {
      window.measured = this
      return start.apply(this, args)
    }
  })
  await page.keyboard.press('Shift+m')
  await page.locator('canvas[data-camera="1"][data-position="0"]').waitFor()
  const buttons = await page.locator('.cam-strip button').count()
  if (!recheck) assert.equal(buttons, 40)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Performance.enable')
  const snap = async () =>
    Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]))
  const start = await snap()
  await page.getByRole('button', { name: '멀티캠 재생', exact: true }).click()
  await page.waitForFunction(() => +document.querySelector('.cam-grid canvas').dataset.frame >= 104)
  await page.getByRole('button', { name: '멀티캠 정지', exact: true }).click()
  const stop = await snap()
  const stats = await page.evaluate(() => {
    const { drawn, missed, starved, maxGap, underruns } = window.measured.stats
    return { drawn, missed, starved, maxGap, underruns }
  })
  const slider = page.getByLabel('멀티캠 위치')
  for (const n of [32, 75, 155, 239, 0]) {
    await slider.fill(String(n))
    await page.locator('canvas[data-position="' + n + '"][data-camera="' + ((n % 2) + 1) + '"]').waitFor()
    assert.equal(await page.locator('.cam-strip [aria-current="true"]').textContent(), String((n % 2) + 1))
  }
  const result = { buttons, ...stats }
  for (const metric of ['TaskDuration', 'ScriptDuration', 'LayoutDuration', 'RecalcStyleDuration'])
    result[metric] = (stop[metric] - start[metric]) * 1000
  assert.deepEqual(errors, [])
  assert.ok(result.drawn > 90)
  writeFileSync(folder + '/multicam-dense.json', JSON.stringify(result, null, 2))
  console.log('PASS multicam-dense', result)
} finally {
  await browser.close()
}
