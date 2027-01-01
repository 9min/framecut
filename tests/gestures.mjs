import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
const folder = '.loop/evidence/' + (process.env.RUN || '004')
mkdirSync(folder, { recursive: true })
const b = await chromium.launch({ channel: 'chrome' })
const page = await b.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(5500)
const btn = (name) => page.getByRole('button', { name, exact: true })
try {
  await page.goto(process.env.FRAMECUT_RECHECK === '1' ? 'http://127.0.0.1:5194' : 'http://127.0.0.1:5180')
  await page.locator('canvas[data-frame]').waitFor()
  const first = page.locator('.V1 .clip').first()
  const box = await first.boundingBox()
  const pos = async () => await first.boundingBox()
  const drag = async (x, offset, cancel = false) => {
    await page.mouse.move(x, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(x + offset, box.y + box.height / 2, { steps: 8 })
    if (cancel) await page.keyboard.press('Escape')
    await page.mouse.up()
  }
  await drag(box.x + box.width - 4, -55, true)
  assert.deepEqual(await pos(), box)
  await drag(box.x + box.width - 4, -55)
  const trimmed = await pos()
  assert.ok(trimmed.width < box.width - 45)
  await drag(box.x + 50, 28)
  assert.ok((await pos()).x > box.x + 20)
  await btn('실행 취소').click()
  await btn('실행 취소').click()
  assert.deepEqual(await pos(), box)
  await btn('V1 잠금').click()
  await drag(box.x + box.width - 4, -80)
  assert.deepEqual(await pos(), box)
  await btn('V1 잠금').click()
  await btn('Pine Forest.mp4 미리보기').click()
  await btn('재생 위치에 삽입').click()
  await page.getByText('00:00:38:00', { exact: true }).waitFor()
  await btn('실행 취소').click()
  await btn('Pine Forest.mp4 미리보기').click()
  await btn('덮어쓰기').click()
  await page.getByText('00:00:30:00', { exact: true }).waitFor()
  await btn('실행 취소').click()
  const ops = await page.evaluate(async () => {
    const tick = () => new Promise((r) => requestAnimationFrame(r))
    const durations = []
    for (let i = 0; i < 50; i++) {
      for (const target of ['분할 (S)', '실행 취소']) {
        const count = document.querySelectorAll('.V1 .clip').length
        const t = performance.now()
        document.querySelector('button[aria-label="' + target + '"]').click()
        await tick()
        if (count === document.querySelectorAll('.V1 .clip').length)
          throw Error('no edit ' + i + ' ' + target)
        durations.push(performance.now() - t)
      }
    }
    return durations
  })
  assert.deepEqual(errors, [])
  const result = {
    trimWidth: [box.width, trimmed.width],
    sampleCount: ops.length,
    p95: ops.toSorted((a, b) => a - b)[94],
    ops,
  }
  writeFileSync(folder + '/gestures.json', JSON.stringify(result))
  console.log('PASS · gestures · p95', result.p95)
} finally {
  await b.close()
}
