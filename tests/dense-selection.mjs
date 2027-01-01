import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const folder = '.loop/evidence/' + (process.env.RUN || 'dense-selection')
mkdirSync(folder, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(15000)
  await page.goto(process.env.FRAMECUT_RECHECK === '1' ? 'http://127.0.0.1:5194' : 'http://127.0.0.1:5180')
  await page.waitForSelector('canvas[data-frame]')
  await page.evaluate(async () => {
    const { initial, save } = await import('/src/store.ts')
    const { clip, validate } = await import('/src/model.ts')
    const s = initial(),
      p = s.project
    p.tracks = { order: ['V3', 'V2', 'V1', 'A1', 'A2'], names: {} }
    p.clips = p.tracks.order.flatMap((lane, i) =>
      Array.from({ length: 1800 }, (_, k) => ({
        ...clip(p.assets[lane.startsWith('A') ? 6 : (k + i) % 6], 60 * k, lane),
        id: lane + '-' + k,
        len: 60,
        group: i === 2 || i === 3 ? 'linked-' + k : undefined,
      })),
    )
    s.revision = 1
    s.selection = p.clips[0].id
    s.head = 1
    validate(p)
    await save(s, {})
  })
  await page.reload()
  await page.waitForSelector('[data-clip="V1-1799"]')
  assert.equal(await page.locator('.clip.compact').count(), 9000)
  await page.locator('[data-clip="V1-1255"]').hover({ force: true })
  const values = await page.evaluate(async () => {
    const tick = () => new Promise((r) => requestAnimationFrame(() => r(performance.now())))
    const element = (i, lane = 'V1') => document.querySelector('[data-clip="' + lane + '-' + i + '"]')
    const times = [],
      counts = []
    for (let k = 0; k <= 30; k++) {
      const cut = 1255 + ((k * 13) % 39)
      const target = element(cut)
      target.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, key: 'A', code: 'KeyA', shiftKey: true }),
      )
      await tick()
      if (!document.querySelector('[data-track-select=backward]')) throw Error('선택 도구 전환 실패')
      const t = await tick()
      target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
      const time = (await tick()) - t
      for (const lane of ['V3', 'V2', 'V1', 'A1', 'A2']) {
        if (
          element(cut, lane).getAttribute('aria-pressed') !== 'true' ||
          element(cut + 1, lane).getAttribute('aria-pressed') !== 'false'
        )
          throw Error('선택 경계 불일치 ' + lane)
      }
      const count = document.querySelectorAll('.clip.selected').length
      if (count !== 5 * (cut + 1)) throw Error('선택 개수 불일치 ' + count)
      if (k) {
        times.push(time)
        counts.push(count)
      }
    }
    const sorted = times.toSorted((a, b) => a - b)
    return { p50: sorted[14], p95: sorted[28], worst: sorted.at(-1), times, counts }
  })
  await page.keyboard.press('a')
  await page.locator('[data-clip="V1-400"]').dispatchEvent('pointerdown', { button: 0, shiftKey: true })
  await page.waitForFunction(() => document.querySelectorAll('.clip.selected').length === 2800)
  assert.equal(await page.locator('.V1 .clip.selected').count(), 1400)
  assert.equal(await page.locator('.A1 .clip.selected').count(), 1400)
  assert.deepEqual(errors, [])
  const result = { ...values, linked: 2800 }
  writeFileSync(folder + '/dense-selection.json', JSON.stringify(result, null, 2))
  console.log('PASS dense-selection', values.p50, values.p95, values.worst)
} finally {
  await browser.close()
}
