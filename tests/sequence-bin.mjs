import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
const dir = '.loop/evidence/' + (process.env.RUN || 'sequence-bin')
mkdirSync(dir, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const compare = process.env.FRAMECUT_RECHECK === '1'
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(15000)
  await page.goto(compare ? 'http://127.0.0.1:5194' : 'http://127.0.0.1:5180')
  await page.waitForSelector('.stage canvas[data-frame]')
  await page.evaluate(async () => {
    const { initial, save } = await import('/src/store.ts')
    const { validate, clip } = await import('/src/model.ts')
    const s = initial(),
      p = s.project
    p.sequences = Array.from({ length: 3000 }, (_, i) => ({
      id: 's-' + i,
      name: '현장 ' + String(i).padStart(4, '0'),
      frames: 60,
      clips: [{ ...clip(p.assets[0], 0), id: 'shot-' + i, len: 60 }],
      markers: [],
      muted: {},
      locks: {},
    }))
    validate(p)
    s.revision = 1
    await save(s, {})
  })
  await page.reload()
  const rows = page.locator('.seq-bin-row')
  await rows.first().waitFor()
  const metrics = await page.evaluate(async () => {
    const input = document.querySelector('input[aria-label="미디어 검색"]')
    const tick = () => new Promise((resolve) => requestAnimationFrame(() => resolve(performance.now())))
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    const times = []
    const nodes = document.querySelectorAll('.seq-bin-row').length
    const loaded = performance.now()
    for (let i = 0; i < 24; i++) {
      const narrow = i % 2 === 0
      await tick()
      const begin = performance.now()
      set.call(input, narrow ? '현장 2999' : '')
      input.dispatchEvent(new Event('input', { bubbles: true }))
      const t = await tick()
      const text = document.querySelector('.seq-bin summary')?.textContent
      if (text !== '시퀀스 · ' + (narrow ? 1 : 3000)) throw Error('wrong count ' + text)
      if (i >= 2) times.push(t - begin)
    }
    const ordered = times.toSorted((a, b) => a - b)
    const box = document.querySelector('.seq-scroll') ?? document.querySelector('.seq-bin')
    box.scrollTop = box.scrollHeight
    await tick()
    await tick()
    return { loaded, nodes, times, p50: ordered[10], p95: ordered[20], worst: ordered.at(-1) }
  })
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const last = btn('현장 2999 시퀀스 구간 선택')
  await last.waitFor()
  await last.focus()
  await page.screenshot({ path: dir + '/sequence-bin.png' })
  if (!compare) {
    assert.ok(metrics.nodes <= 16 && metrics.nodes >= 3)
    await last.press('Home')
    await btn('현장 0000 시퀀스 구간 선택').waitFor()
    await page.waitForFunction(
      () => document.activeElement.getAttribute('aria-label') === '현장 0000 시퀀스 구간 선택',
    )
    for (let i = 0; i < 10; i++) await page.keyboard.press('PageDown')
    const focused = () => page.evaluate(() => document.activeElement.getAttribute('aria-label'))
    assert.equal(await focused(), '현장 0030 시퀀스 구간 선택')
    await page.keyboard.press('Tab')
    assert.equal(await focused(), '현장 0031 시퀀스 추가')
    await page.keyboard.press('Shift+Tab')
    assert.equal(await focused(), '현장 0030 시퀀스 구간 선택')
    await page.keyboard.press('End')
    await page.waitForFunction(
      () => document.activeElement.getAttribute('aria-label') === '현장 2999 시퀀스 구간 선택',
    )
    await last.press('ArrowUp')
    await page.waitForFunction(
      () => document.activeElement.getAttribute('aria-label') === '현장 2998 시퀀스 구간 선택',
    )
  }
  await last.click()
  await page.locator('.seq-source').getByText('현장 2999', { exact: true }).waitFor()
  assert.deepEqual(errors, [])
  writeFileSync(dir + '/sequence-bin.json', JSON.stringify(metrics, null, 2))
  console.log('PASS sequence-bin', metrics.nodes, metrics.p50, metrics.p95, metrics.worst)
} finally {
  await browser.close()
}
