import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
const folder = '.loop/evidence/' + (process.env.RUN || '039')
mkdirSync(folder, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const btn = (name) => page.getByRole('button', { name, exact: true })
  await page.goto('http://127.0.0.1:5180')
  await page.waitForSelector('.stage canvas[data-frame]')
  const read = async () => {
    await page.waitForSelector('.saved[title="저장됨"]')
    return page.evaluate(async () => {
      const { restore } = await import('/src/store.ts')
      const { project: p } = await restore()
      return p.clips
        .slice(0, 2)
        .map((c) => ({ start: c.start, len: c.len, keys: c.motion?.map((k) => [k.frame, k.opacity]) ?? [] }))
    })
  }
  await btn('클립 Golden Hour.mp4').click()
  await btn('클립 복사 (⌘·Ctrl+C)').click()
  await btn('클립 Dolomites.mp4').click()
  await btn('클립 Pine Forest.mp4').click({ modifiers: ['Shift'] })
  await page.keyboard.press('Control+Alt+v')
  await page.getByLabel('밝기 · 대비 · 채도').uncheck()
  await page.getByLabel('LUT · 키 · 마스크', { exact: true }).uncheck()
  await page.screenshot({ path: folder + '/attributes.png' })
  await btn('2개 클립에 적용').click()
  const applied = await read()
  assert.deepEqual(
    applied.map((c) => c.keys.at(-1)),
    [
      [173, 0],
      [123, 0],
    ],
  )
  await page.keyboard.press('Control+z')
  const undone = await read()
  assert.deepEqual(
    undone.map((c) => c.keys),
    [[], []],
  )
  await btn('속성 붙여넣기').click()
  await btn('2개 클립에 적용').click()
  await page.waitForSelector('.saved[title="저장됨"]')
  await page.reload()
  await page.waitForSelector('.stage canvas[data-frame]')
  const restored = await read()
  assert.deepEqual(restored, applied)
  assert.deepEqual(errors, [])
  writeFileSync(folder + '/attributes.json', JSON.stringify({ applied, undone, restored }, null, 2))
  console.log('PASS attributes · 164f → 174f + 124f, undo and reload')
} finally {
  await browser.close()
}
