import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const folder = '.loop/evidence/' + (process.env.RUN || 'dense')
mkdirSync(folder, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('http://127.0.0.1:5180')
  await page.waitForSelector('canvas[data-frame]')
  await page.evaluate(async () => {
    const { initial, save } = await import('/src/store.ts')
    const { clip, validate } = await import('/src/model.ts')
    const s = initial()
    const p = s.project
    p.tracks = { order: ['V3', 'V2', 'V1', 'A1', 'A2'], names: {} }
    p.clips = p.tracks.order.flatMap((lane, i) =>
      Array.from({ length: 1800 }, (_, k) => ({
        ...clip(p.assets[lane.startsWith('A') ? 6 : (i + k) % 6], k * 60, lane),
        id: lane + '-' + k,
        len: 60,
      })),
    )
    s.revision = 1
    s.selection = p.clips[0].id
    s.head = 1
    validate(p)
    await save(s, {})
  })
  const t = Date.now()
  await page.reload()
  await page.waitForSelector('canvas[data-frame]')
  const loadMs = Date.now() - t
  await page.waitForTimeout(300)
  const values = await page.evaluate(async () => {
    const slider = document.querySelector('[aria-label="타임라인 확대"]')
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    function zoom(n) {
      set.call(slider, String(Math.log(n)))
      slider.dispatchEvent(new Event('input', { bubbles: true }))
    }
    const tick = () => new Promise((r) => requestAnimationFrame(() => r(performance.now())))
    const times = async (fn) => {
      const gaps = []
      for (let k = 0; k < 25; k++) {
        const t = await tick()
        fn(k)
        const dt = (await tick()) - t
        if (k) gaps.push(dt)
      }
      const sorted = gaps.slice().sort((a, b) => a - b)
      return { p50: sorted[11], p95: sorted[22], worst: sorted[23], gaps }
    }
    const all = document.querySelectorAll('.clip').length
    const fits = await times((k) => zoom(0.62 + 0.015 * k))
    const count = document.querySelectorAll('.clip').length
    const picks = await times((k) => {
      const el = document.querySelector('[data-clip="V1-' + (k * 37 + 1) + '"]')
      el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter', code: 'Enter' }))
    })
    const picked = document.querySelector('.clip.selected')?.dataset.clip
    const across = await times((k) => zoom(1.15 + 0.055 * k))
    const zoomClips = document.querySelectorAll('.clip').length
    return { all, count, picked, zoomClips, fits, picks, across }
  })
  await page.keyboard.press('Shift+z')
  await page.locator('[data-clip="V2-1700"]').press('Enter')
  await page.waitForSelector('canvas[data-frame="102000"]')
  assert.equal(await page.locator('[data-clip="V2-1700"]').getAttribute('aria-pressed'), 'true')
  assert.equal(values.picked, 'V1-889')
  assert.ok(values.zoomClips > 0 && values.zoomClips < values.count)
  assert.equal(values.all, 9000)
  assert.equal(values.count, 9000)
  const v2 = page.locator('[data-clip="V2-1700"]')
  const target = page.locator('[data-clip="V1-917"]')
  await target.dispatchEvent('pointerdown', { button: 0, shiftKey: true })
  await page.waitForFunction(() => document.querySelectorAll('.clip.selected').length === 2)
  assert.equal(await v2.getAttribute('aria-pressed'), 'true')
  assert.equal(await target.getAttribute('aria-pressed'), 'true')
  await page.keyboard.press('Escape')
  await page.evaluate(() => {
    const slider = document.querySelector('[aria-label="타임라인 확대"]')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(
      slider,
      String(Math.log(4.5)),
    )
    slider.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const dragClip = page.locator('[data-clip="V2-1700"]')
  await dragClip.scrollIntoViewIfNeeded()
  const rect = await dragClip.boundingBox()
  assert.ok(rect.width > 2.4 && rect.width < 4, JSON.stringify(rect))
  const x = rect.x + rect.width / 2,
    y = rect.y + rect.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 20, y, { steps: 5 })
  const dragging = page.locator('.V2 .clip.dragging')
  await dragging.waitFor()
  assert.equal(await dragging.getAttribute('data-clip'), 'V2-1700')
  const moved = await dragging.boundingBox()
  assert.ok(Math.abs(moved.x - rect.x - 20) < 2.5)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  assert.ok(Math.abs((await dragClip.boundingBox()).x - rect.x) < 0.05)
  await dragClip.press('Enter')
  await page.keyboard.press('Equal')
  await page.waitForFunction(() => !document.querySelector('.compact-surface'))
  assert.equal(await dragClip.getAttribute('aria-pressed'), 'true')
  await page.waitForFunction(() => document.activeElement?.dataset.clip === 'V2-1700', null, {
    timeout: 2200,
  })
  await page.keyboard.press('Shift+z')
  await page.waitForFunction(() => document.querySelectorAll('.clip.compact').length === 9000)
  await page.waitForFunction(() => document.activeElement?.dataset.clip === 'V2-1700', null, {
    timeout: 2200,
  })
  await page.screenshot({ path: folder + '/dense-timeline.png' })
  assert.deepEqual(errors, [])
  writeFileSync(folder + '/dense-timeline.json', JSON.stringify({ loadMs, ...values, errors }, null, 2))
  console.log('PASS dense-timeline', {
    loadMs,
    ...Object.fromEntries(
      Object.entries(values).map(([k, v]) => [k, v?.gaps ? [v.p50, v.p95, v.worst].map(Math.round) : v]),
    ),
  })
} finally {
  await browser.close()
}
