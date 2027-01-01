import { project } from './edit-kit.mjs'
import assert from 'node:assert/strict'

await project(
  'health',
  async ({ page, click, btn, key, jump, shot }) => {
    const signal = btn('재생 상태')
    const panel = page.locator('#playback-report')
    assert.equal(await signal.getAttribute('data-signal'), 'idle')
    await signal.click()
    assert.match(await panel.innerText(), /재생하면/)
    await key('Escape')
    assert.equal(await panel.count(), 0)
    assert.ok(await signal.evaluate((el) => el === document.activeElement))
    await jump(45)
    await click('재생')
    await page.waitForFunction(() => window.__fcStats().drawn >= 5)
    // Make the main thread miss real presentation deadlines in this isolated test.
    const before = await page.evaluate(() => {
      const stats = window.__fcStats()
      const until = performance.now() + 240
      while (performance.now() < until) {
        /* deliberately stall rendering */
      }
      return stats
    })
    await page.waitForSelector('[data-signal="warn"]')
    assert.equal(await btn('일시 정지').count(), 1)
    await click('일시 정지')
    const { firstMissed, missed, drawn, maxGap } = await page.evaluate(() => window.__fcStats())
    assert.ok(missed >= 3 && maxGap > 140)
    if (!before.missed) assert.equal(firstMissed, 45 + before.drawn)
    await click('재생 상태')
    assert.equal(Number(await panel.locator('[data-stat="missed"]').textContent()), missed)
    assert.equal(Number(await panel.locator('[data-stat="drawn"]').textContent()), drawn)
    await shot('-dropped')
    await panel.getByRole('button', { name: /첫 누락 위치로 이동/ }).click()
    await page.waitForSelector('.stage canvas[data-frame="' + firstMissed + '"]')
    assert.equal(await panel.count(), 0)
    await click('재생 상태')
    await click('미리보기만 540p로 낮추기')
    await page.waitForFunction(() => document.querySelector('.stage canvas').height === 540)
    await click('재생')
    await page.waitForFunction(() => window.__fcStats().drawn >= 6 && window.__fcStats().resolution === 540)
    await click('일시 정지')
    const clean = await page.evaluate(() => window.__fcStats())
    assert.equal(clean.firstMissed, null)
    assert.equal(await signal.getAttribute('data-signal'), 'ok')
    await click('재생 상태')
    assert.match(await panel.innerText(), /540p/)
    for (const [width, height] of [
      [1440, 900],
      [1024, 768],
      [390, 844],
      [320, 660],
    ]) {
      if (width === 390) {
        await click('미디어 패널')
        await click('속성 패널')
        await signal.click()
      }
      await page.setViewportSize({ width, height })
      const size = await panel.evaluate((el) => {
        const box = el.getBoundingClientRect()
        const header = el.closest('header')
        const monitor = el.closest('.monitor').getBoundingClientRect()
        return {
          header: header.scrollWidth - header.clientWidth,
          panel: el.scrollWidth - el.clientWidth,
          clipped:
            box.left < monitor.left ||
            box.right > monitor.right ||
            box.bottom > monitor.bottom ||
            !el.contains(document.elementFromPoint(box.left + 16, box.top + 16)),
        }
      })
      assert.ok(size.header <= 1 && size.panel <= 1 && !size.clipped, JSON.stringify({ width, size }))
      if (width === 390) await shot('-mobile')
    }
    await page.setViewportSize({ width: 1440, height: 900 })
    await click('프로젝트 메뉴')
    await page.getByRole('dialog').getByRole('button', { name: '새 프로젝트', exact: true }).click()
    assert.equal(await signal.getAttribute('data-signal'), 'idle')
    await click('재생 상태')
    assert.match(await panel.innerText(), /재생하면/)
    return { firstMissed, missed, drawn, maxGap, next: clean.drawn }
  },
  ['A'],
)
