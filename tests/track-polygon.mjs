import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'
import { center, movingTarget, sampleFrames } from './subject.mjs'
const file = movingTarget('track-polygon')
await project(
  'track-polygon',
  async ({ page, click, btn, key, jump, shot, render, total }) => {
    await total(4)
    await jump(60)
    await key('Shift+l')
    await page.locator('.clip[data-adjustment=true]').waitFor()
    await page.locator('.grades summary').click()
    await click('다각형 마스크 편집')
    const surface = page.locator('.poly-stage[data-display="edit"]')
    await surface.waitFor()
    const box = await surface.boundingBox()
    for (const [x, y] of [
      [300, 145],
      [338, 180],
      [300, 215],
      [262, 180],
    ])
      await page.mouse.click(box.x + (box.width * x) / 640, box.y + (box.height * y) / 360)
    await key('Enter')
    await click('마스크 적용')
    const client = new Client({ name: 'framecut-polygon-check', version: '1.0' })
    async function call(name, args = {}) {
      const value = await client.callTool({ name, arguments: args })
      assert.ok(!value.isError, value.content[0].text)
      return JSON.parse(value.content[0].text)
    }
    let tracked
    try {
      await client.connect(new StdioClientTransport({ command: process.execPath, args: ['scripts/mcp.mjs'] }))
      const { code } = await call('editor_pair')
      await click('MCP 연결')
      await page.getByLabel('일회용 코드').fill(code)
      await click('이 프로젝트 연결')
      await page.locator('.connected').waitFor()
      const ctx = await call('editor_context')
      const { operations, tracking } = await call('editor_analyze', {
        projectId: ctx.projectId,
        revision: ctx.revision,
        clipId: ctx.clips.find((c) => c.lane === 'V2').id,
        analysis: { type: 'trackMask', frame: 60 },
      })
      assert.equal(operations[0].shape, 'polygon')
      assert.equal(!!operations[0].replace, false)
      assert.equal(tracking.checked, 120)
      assert.equal((await call('editor_context')).revision, ctx.revision)
      tracked = operations[0].points
      await click('MCP 연결')
      await click('연결 해제')
      await click('닫기')
    } finally {
      await client.close()
    }
    await click('마스크 추적')
    const area = page.locator('.mask-surface')
    await area.locator('canvas[data-frame="60"]').waitFor()
    assert.equal(await page.getByLabel('추적 모양').inputValue(), 'polygon')
    await area.locator('polygon').waitFor()
    await page.getByLabel('추적 효과').selectOption('72')
    await click('양방향 추적')
    await btn('경로 적용').waitFor({ timeout: 16000 })
    const drawn = await area.locator('polyline').getAttribute('points')
    assert.equal(drawn, tracked.map((p) => p.x + ',' + p.y).join(' '))
    const measured = []
    for (const [mode, f] of [
      ['처음', 0],
      ['끝', 119],
      ['기준', 60],
    ]) {
      await click(mode)
      await area.locator('canvas[data-frame="' + f + '"]').waitFor()
      const actual = await area
        .locator('.mask-rect')
        .evaluate((el) => [parseFloat(el.style.left) * 6.4, parseFloat(el.style.top) * 3.6])
      const [x, y] = center(f)
      measured.push(+Math.hypot(actual[0] - x, actual[1] - y).toFixed(3))
      assert.ok(measured.at(-1) < 3, JSON.stringify({ actual, x, y }))
    }
    await shot()
    await click('경로 적용')
    await page.locator('.saved[title="저장됨"]').waitFor()
    await page.reload()
    await page.locator('.clip[data-adjustment=true]').click()
    await click('마스크 추적')
    await area.locator('polygon').waitFor()
    assert.equal(await page.getByLabel('추적 모양').inputValue(), 'polygon')
    await click('닫기')
    const { output } = await render()
    const pixels = sampleFrames(output)
    assert.equal(pixels.length, 120 * 640 * 360)
    // The source is an 80x72 patterned rectangle. A diamond leaves the
    // corners sharp. A tracker silently reverting to a box would fail this.
    let insideMax = 0,
      outsideMin = Infinity
    for (let f = 0; f < 120; f++) {
      const [x, y] = center(f)
      function detail(outer) {
        let sum = 0,
          n = 0
        for (let j = -30; j < 30; j++)
          for (let i = -33; i < 33; i++) {
            const distance = Math.abs(i) / 38 + Math.abs(j) / 35
            if (outer ? distance < 1.33 : distance > 0.52) continue
            const k = (f * 360 + y + j) * 640 + x + i
            sum += Math.abs(pixels[k] - pixels[k + 1]) + Math.abs(pixels[k] - pixels[k + 640])
            n++
          }
        return sum / n
      }
      insideMax = Math.max(insideMax, detail(false))
      outsideMin = Math.min(outsideMin, detail(true))
    }
    assert.ok(insideMax < 12 && outsideMin > 28, JSON.stringify({ insideMax, outsideMin }))
    return { measured, insideMax, outsideMin, frames: 120 }
  },
  [file],
)
