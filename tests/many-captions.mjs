import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
const out = '.loop/evidence/' + (process.env.RUN ?? 'local')
mkdirSync(out, { recursive: true })
const b = await chromium.launch({ channel: 'chrome' })
try {
  const page = await b.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(process.env.FRAMECUT_RECHECK === '1' ? 'http://127.0.0.1:5194' : 'http://127.0.0.1:5180')
  await page.locator('.stage canvas[data-frame]').waitFor()
  await page.evaluate(async () => {
    const { save, restore } = await import('/src/store.ts')
    const { clip, blank } = await import('/src/model.ts')
    const { revision } = await restore()
    const p = blank()
    p.clips = Array.from({ length: 5000 }, (_, i) => ({
      ...clip(undefined, i * 60),
      text:
        '인터뷰 자막 ' + String(i + 1).padStart(4, '0') + '\n' + (i % 2 ? '두 번째 줄입니다' : '현장 음성'),
      len: 45,
    }))
    await save({ project: p, revision: revision + 1, head: 0, selection: '' }, {})
  })
  await page.reload()
  await page.locator('.stage canvas[data-frame]').waitFor()
  const result = await page.evaluate(async () => {
    const wait = () => new Promise((r) => requestAnimationFrame(r))
    const measure = async (fn, expected) => {
      const t = performance.now()
      fn()
      do {
        await wait()
      } while (!expected() && performance.now() - t < 5000)
      if (!expected()) throw Error('자막 목록을 확인하세요.')
      // Include layout of the updated list, including the current scroll range.
      document.querySelector('.cues').getBoundingClientRect()
      return performance.now() - t
    }
    const isCount = (n) => document.querySelector('.cue-search small')?.textContent === n + ' / 5000'
    const open = await measure(
      () =>
        [...document.querySelectorAll('.library nav button')]
          .find((b) => b.textContent.trim() === '텍스트')
          .click(),
      () => isCount(5000),
    )
    const input = document.querySelector('[aria-label="자막 검색"]')
    const search = (v, n) =>
      measure(
        () => {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, v)
          input.dispatchEvent(new Event('input', { bubbles: true }))
        },
        () => isCount(n),
      )
    const samples = []
    for (let i = 0; i < 8; i++) {
      samples.push(await search(i % 2 ? '두 번째' : '현장', 2500))
      samples.push(await search('', 5000))
    }
    const narrow = await search('자막 5000', 1)
    const reset = await search('', 5000)
    const list = document.querySelector('.cues')
    const scroll = await measure(
      () => (list.scrollTop = list.scrollHeight),
      () => list.querySelector('button:last-of-type')?.textContent.includes('자막 5000'),
    )
    return {
      open,
      samples,
      p50: samples.toSorted((a, b) => a - b)[7],
      p95: Math.max(...samples),
      narrow,
      reset,
      scroll,
      nodes: list.querySelectorAll('button').length,
      height: list.clientHeight,
    }
  })
  console.log(result)
  writeFileSync(out + '/many-captions.json', JSON.stringify(result, null, 2))
  const last = page.locator('.cues button').last()
  assert.match(await last.innerText(), /자막 5000/)
  await last.click()
  await page.locator('.stage canvas[data-frame="299940"]').waitFor()
  if (process.env.FRAMECUT_RECHECK !== '1') {
    assert.ok(result.nodes <= 24 && result.height >= 132)
    await last.press('Home')
    await page.locator('.cues button:focus').filter({ hasText: '자막 0001' }).waitFor()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await page.locator('.stage canvas[data-frame="60"]').waitFor()
    await page.getByLabel('자막 검색').fill('자막 0003')
    await page.getByLabel('자막 검색').press('Enter')
    await page.locator('.stage canvas[data-frame="120"]').waitFor()
    await page.getByLabel('자막 검색').fill('자막 000')
    const line = page.locator('.cues button span').first()
    const height = (await line.boundingBox()).height
    assert.ok(height > 24 && height < 46, '두 줄이 자막 한 칸을 벗어났습니다.')
    assert.ok(
      await page
        .locator('.T1 .compact')
        .first()
        .evaluate((el) => el.clientWidth >= 1),
      '축소된 클립이 테두리에 가려졌습니다.',
    )
    await page.screenshot({ path: out + '/many-captions.png' })
  }
  assert.deepEqual(errors, [])
} finally {
  await b.close()
}
