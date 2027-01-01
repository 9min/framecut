import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
const dir = '.loop/evidence/' + (process.env.RUN || '031')
mkdirSync(dir, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const p = await browser.newPage()
p.setDefaultTimeout(6000)
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
try {
  await p.goto('http://127.0.0.1:5180')
  const cache = () => p.evaluate(() => window.__fcCache())
  const click = (name) => p.getByRole('button', { name, exact: true }).click()
  const saved = () => p.waitForSelector('.saved[title="저장됨"]')
  const samples = []
  for (let i = 0; i < 10; i++) {
    await click('프로젝트 메뉴')
    await p.locator('dialog').getByRole('button', { name: '새 프로젝트', exact: true }).click()
    await p.locator('.empty-stage').waitFor()
    await p.locator('.stage canvas:not([data-frame])').waitFor()
    await p.locator('input[multiple]').setInputFiles('.loop/media/' + (i % 2 ? 'B' : 'A') + '.mp4')
    await p.locator('.V1 .clip').waitFor()
    await p.keyboard.press('l')
    await p.waitForFunction(() => +document.querySelector('.stage canvas').dataset.frame >= 2)
    await p.keyboard.press('k')
    await saved()
    samples.push(await cache())
  }
  await click('실행 취소')
  await p.locator('.empty-stage').waitFor()
  await saved()
  await click('실행 취소')
  await p.getByRole('button', { name: '클립 A.mp4' }).waitFor()
  await saved()
  await p.waitForSelector('.stage canvas[data-frame]')
  const restored = await cache()
  await click('다시 실행')
  await p.locator('.empty-stage').waitFor()
  await saved()
  await click('다시 실행')
  await p.getByRole('button', { name: '클립 B.mp4' }).waitFor()
  await saved()
  await p.keyboard.press('Home')
  await p.waitForSelector('canvas[data-frame="0"]')
  const pixel = await p
    .locator('.stage canvas')
    .evaluate((c) => [...c.getContext('2d').getImageData(200, 300, 1, 1).data])
  const final = await cache()
  writeFileSync(dir + '/lifecycle.json', JSON.stringify({ samples, restored, final, pixel, errors }, null, 2))
  console.log({ first: samples[0], last: samples.at(-1), restored, final, pixel, errors })
  assert.ok(pixel[0] > pixel[1])
  assert.deepEqual(errors, [])
  for (const entry of [...samples, restored, final]) {
    assert.equal(entry.blobs, 1)
    assert.equal(entry.inputs, 1)
    assert.equal(entry.retired, 0)
  }
} finally {
  await browser.close()
}
