import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
const folder = '.loop/evidence/' + (process.env.RUN || 'local')
mkdirSync(folder, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const btn = (name) => page.getByRole('button', { name, exact: true })
page.setDefaultTimeout(17000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
try {
  const url = process.env.FRAMECUT_RECHECK === '1' ? 'http://127.0.0.1:5194' : 'http://127.0.0.1:5180'
  await page.goto(url)
  await page.locator('.stage canvas[data-frame]').waitFor()
  await btn('프로젝트 메뉴').click()
  await btn('새 프로젝트').click()
  await page.locator('input[multiple]').setInputFiles('.loop/media/long-gop.mp4')
  await page.locator('.V1 .clip').waitFor()
  await btn('long-gop.mp4 미리보기').click()
  await btn('프록시 만들기').click()
  await btn('프록시 삭제').waitFor()
  await btn('닫기').click()
  await btn('재생 위치').click()
  await page.getByLabel('재생 위치', { exact: true }).fill('3.8')
  await page.keyboard.press('Enter')
  const frame = page.locator('.stage canvas[data-frame="114"]')
  await frame.waitFor()
  await page.keyboard.press('m')
  await page.locator('.saved[title="저장됨"]').waitFor()
  await page.addInitScript(() => {
    const probe = (window.decodeTest = { widths: [], reads: 0, first: 0 })
    const prepare = VideoDecoder.prototype.configure
    VideoDecoder.prototype.configure = function (config) {
      probe.widths.push(config.codedWidth)
      return prepare.call(this, config)
    }
    const getFile = FileSystemDirectoryHandle.prototype.getFileHandle
    FileSystemDirectoryHandle.prototype.getFileHandle = function (...args) {
      if (this.name === 'framecut-proxy-v1') probe.reads++
      return getFile.apply(this, args)
    }
    const obs = new MutationObserver(() => {
      if (document.querySelector('.stage canvas[data-frame="114"]')) {
        probe.first = performance.now()
        obs.disconnect()
      }
    })
    obs.observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-frame'],
    })
  })
  const trials = []
  for (let i = 0; i < 3; i++) {
    await page.reload()
    await btn('프록시 사용 중').waitFor()
    await frame.waitFor()
    trials.push(await page.evaluate(() => structuredClone(window.decodeTest)))
  }
  await btn('프록시 사용 중').click()
  await frame.waitFor()
  await btn('원본 사용 중').click()
  await frame.waitFor()
  const toggles = await page.evaluate(() => window.decodeTest)
  const before = trials.at(-1)
  const result = {
    first: trials.map((t) => t.first).toSorted((a, b) => a - b)[1],
    original: trials.flatMap((t) => t.widths).filter((x) => x >= 3840).length,
    reads: toggles.reads - before.reads,
    trials,
    toggles,
  }
  if (process.env.FRAMECUT_RECHECK !== '1') {
    // A blocked OPFS request must not freeze the editor. Once it resolves the
    // same frame should switch back to its preview without moving the head.
    await page.addInitScript(() => {
      const real = FileSystemDirectoryHandle.prototype.getDirectoryHandle
      FileSystemDirectoryHandle.prototype.getDirectoryHandle = async function (...args) {
        if (args[0] === 'framecut-proxy-v1')
          await new Promise((resolve) => {
            window.resumeCache = resolve
          })
        return real.apply(this, args)
      }
    })
    await page.reload()
    await frame.waitFor()
    const fallback = await page.evaluate(() => structuredClone(window.decodeTest))
    assert.deepEqual(fallback.widths, [3840])
    await page.evaluate(() => window.resumeCache())
    await btn('프록시 사용 중').waitFor()
    await frame.waitFor()
    const late = await page.evaluate(() => structuredClone(window.decodeTest))
    assert.deepEqual(late.widths, [3840, 960])
    result.late = { fallback, late }
  }
  console.log('Proxy startup', result)
  writeFileSync(folder + '/proxy-warm.json', JSON.stringify(result, null, 2))
  assert.ok(trials.every((t) => t.widths.includes(960)))
  assert.ok(toggles.widths.includes(3840))
  assert.deepEqual(errors, [])
  if (process.env.FRAMECUT_RECHECK !== '1') {
    assert.equal(result.original, 0)
    assert.equal(result.reads, 0)
  }
} finally {
  await browser.close()
}
