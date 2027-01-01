import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
export async function project(name, test, files = ['A', 'B']) {
  const folder = '.loop/evidence/' + (process.env.RUN || 'local')
  mkdirSync(folder, { recursive: true })
  const browser = await chromium.launch({ channel: 'chrome' })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (entry) => {
    if (entry.type() === 'error' && /two children with the same key/.test(entry.text()))
      errors.push(entry.text())
  })
  page.setDefaultTimeout(6500)
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const click = (name) => btn(name).click()
  const key = (k) => page.keyboard.press(k)
  const input = async (label, value) => {
    const i = page.getByLabel(label, { exact: true })
    await i.fill(String(value))
    await i.press('Enter')
  }
  const jump = async (f) => {
    await click('재생 위치')
    await input('재생 위치', f / 30)
    await page.waitForSelector('canvas[data-frame="' + f + '"]')
  }
  const total = async (n) =>
    page
      .getByText('00:00:' + String(n).padStart(2, '0') + ':00', { exact: true })
      .first()
      .waitFor()
  const shot = (suffix = '') => page.screenshot({ path: folder + '/' + name + suffix + '.png' })
  async function render(tag = '', fps) {
    const output = folder + '/' + name + tag + '.mp4'
    await click('내보내기')
    if (fps) await page.getByLabel('출력 프레임 속도').selectOption(String(fps))
    const dl = page.waitForEvent('download', { timeout: 60000 })
    await click('MP4로 저장')
    await (await dl).saveAs(output)
    await page.locator('dialog').waitFor({ state: 'hidden' })
    const pix = execFileSync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-i',
        output,
        '-vf',
        'scale=240:135:flags=area,format=gray',
        '-f',
        'rawvideo',
        'pipe:1',
      ],
      { maxBuffer: 64 * 1024 * 1024 },
    )
    const at = (f, x, y) => pix[(f * 135 + y) * 240 + x]
    const codes = Array.from({ length: pix.length / 135 / 240 }, (_, f) => {
      let id = 0
      for (let i = 0; i < 10; i++) if (at(f, 10 + Math.round(i * 13.5), 10) > 128) id += 1 << i
      return id
    })
    return { output, at, codes }
  }
  try {
    await page.goto(process.env.FRAMECUT_RECHECK === '1' ? 'http://127.0.0.1:5194' : 'http://127.0.0.1:5180')
    await page.waitForSelector('canvas[data-frame]')
    await click('프로젝트 메뉴')
    await click('새 프로젝트')
    await page
      .locator('input[type=file][multiple]')
      .setInputFiles(files.map((n) => (n.includes('/') ? n : '.loop/media/' + n + '.mp4')))
    await page.locator('.V1 .clip').first().waitFor()
    const summary = await test({ page, click, btn, key, input, jump, total, shot, render, folder })
    assert.deepEqual(errors, [])
    writeFileSync(folder + '/' + name + '.json', JSON.stringify({ summary, errors }, null, 2))
    console.log('PASS', name, summary)
  } catch (e) {
    console.error(
      errors,
      await page.locator('output').allTextContents(),
      await page.locator('dialog p').allTextContents(),
    )
    await shot('-fail')
    throw e
  } finally {
    await browser.close()
  }
}
