import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
const dir = '.loop/evidence/' + (process.env.RUN || '022')
mkdirSync(dir, { recursive: true })
const b = await chromium.launch({ channel: 'chrome' })
const p = await b.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
p.setDefaultTimeout(5000)
const btn = (name) => p.getByRole('button', { name, exact: true })
const press = (key) => p.keyboard.press(key)
const sel = p.locator('.clip.selected')
const state = () => sel.evaluateAll((els) => els.map((e) => +e.dataset.start).sort((a, b) => a - b))
try {
  await p.goto('http://127.0.0.1:5180')
  await p.waitForSelector('.stage canvas[data-frame]')
  const video = btn('클립 Golden Hour.mp4'),
    caption = btn('클립 구름을 지나')
  await video.click()
  await caption.click({ modifiers: ['Shift'] })
  assert.deepEqual(await state(), [575, 736])
  await press('c')
  await p.locator('.tracks.razor').waitFor()
  await press('v')
  await p.locator('.tracks.razor').waitFor({ state: 'detached' })
  await p.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyC' }))
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'KeyC', bubbles: true, isComposing: true }),
    )
  })
  assert.equal(await p.locator('.tracks.razor').count(), 0)
  assert.deepEqual(await state(), [575, 736])
  await press('Control+g')
  await btn('주황 라벨').click()
  assert.equal(await p.locator('.clip[data-label="orange"]').count(), 2)
  await p.screenshot({ path: dir + '/group.png' })
  await press('Escape')
  await video.click()
  assert.equal(await sel.count(), 2)
  await btn('T1 잠금').click()
  await press('Alt+ArrowRight')
  await p.locator('output').filter({ hasText: '잠겨' }).waitFor()
  assert.deepEqual(await state(), [575, 736])
  await btn('T1 잠금').click()
  await press('Alt+ArrowLeft')
  await p.locator('output').filter({ hasText: '겹칩니다' }).waitFor()
  assert.deepEqual(await state(), [575, 736])
  await press('n')
  const box = await video.boundingBox()
  await p.mouse.move(box.x + 34, box.y + 35)
  await p.mouse.down()
  await p.mouse.move(box.x + 98, box.y + 35, { steps: 7 })
  await p.mouse.up()
  const after = await state()
  assert.ok(after[0] > 610 && after[1] - after[0] === 161)
  await p.locator('.saved[title="저장됨"]').waitFor()
  await p.reload()
  await p.waitForSelector('.stage canvas[data-frame]')
  assert.deepEqual(await state(), after)
  await press('Control+d')
  assert.equal(await p.locator('.clip').count(), 11)
  await press('Control+z')
  assert.deepEqual(await state(), after)
  await press('Control+c')
  await press('End')
  await press('Control+v')
  assert.equal(await p.locator('.clip').count(), 11)
  await press('Delete')
  assert.equal(await p.locator('.clip').count(), 9)
  await press('Control+z')
  assert.equal(await sel.count(), 2)
  await press('Control+Shift+g')
  await press('Escape')
  await p.locator('.V1 .clip').last().click()
  assert.equal(await sel.count(), 1)
  await press('a')
  await p
    .locator('.V1 .clip')
    .nth(1)
    .click({ modifiers: ['Shift'] })
  assert.equal(await p.locator('.V1 .clip.selected').count(), 6)
  assert.equal(await p.locator('.T1 .clip.selected').count(), 1)
  assert.equal(await sel.count(), 7)
  assert.deepEqual(errors, [])
  writeFileSync(
    dir + '/group.json',
    JSON.stringify({
      before: [575, 736],
      after,
      locked: true,
      overlapRejected: true,
      pasted: true,
      undo: true,
      errors,
    }),
  )
  console.log('PASS · group, lock, drag, markers, paste, undo, A selection', after)
} catch (e) {
  console.error(errors, await state(), await p.locator('output').allTextContents())
  await p.screenshot({ path: dir + '/group-fail.png' })
  throw e
} finally {
  await b.close()
}
