import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { project } from './edit-kit.mjs'
import assert from 'node:assert/strict'
import { movingTarget, detail, sampleFrames, center } from './subject.mjs'

const file = movingTarget('track-mask')
await project(
  'track-mask',
  async ({ page, key, btn, click, jump, input, shot, render, total }) => {
    await total(4)
    await jump(60)
    await key('Shift+l')
    const layer = page.locator('.clip[data-adjustment=true]')
    await layer.waitFor()
    await click('마스크 추적')
    const area = page.locator('.mask-surface')
    const ready = (f) => area.locator('canvas[data-frame="' + f + '"]').waitFor()
    await ready(60)
    const rect = await area.boundingBox()
    const move = (x, y) =>
      page.mouse.move(rect.x + (rect.width * x) / 640, rect.y + (rect.height * y) / 360, { steps: 4 })
    await move(257, 142)
    await page.mouse.down()
    await move(343, 218)
    await page.mouse.up()
    await input('영역 중심 X', 46.875)
    await input('영역 중심 Y', 50)
    await input('영역 너비', 13.5)
    await input('영역 높이', 21.5)
    await page.getByLabel('추적 모양').selectOption('none')
    await page.getByLabel('추적 효과').selectOption('72')
    await shot('-box')
    await click('양방향 추적')
    await click('추적 취소')
    await btn('양방향 추적').waitFor()
    await click('양방향 추적')
    await btn('경로 적용').waitFor({ timeout: 16000 })
    const points = await area.locator('polyline').evaluate((el) =>
      el
        .getAttribute('points')
        .trim()
        .split(' ')
        .map((p) => p.split(',').map(Number)),
    )
    assert.ok(points.length > 2 && points.length < 120)
    const check = async (f) => {
      await ready(f)
      const location = await area
        .locator('.mask-rect')
        .evaluate((el) => [parseFloat(el.style.left) * 6.4, parseFloat(el.style.top) * 3.6])
      const expected = center(f)
      assert.ok(
        Math.hypot(...location.map((v, i) => v - expected[i])) < 3,
        JSON.stringify({ f, location, expected }),
      )
    }
    await click('처음')
    await check(0)
    await click('끝')
    await check(119)
    await click('기준')
    await check(60)
    await click('추적 다음 프레임')
    await check(61)
    await input('영역 중심 X', 38)
    await click('경로 수정 취소')
    await check(61)
    await click('경로 수정 다시 실행')
    assert.equal(await page.getByLabel('영역 중심 X').inputValue(), '38')
    await click('경로 수정 취소')
    await click('기준')
    await check(60)
    await shot()
    await page.setViewportSize({ width: 390, height: 650 })
    await shot('-narrow')
    assert.ok(await page.locator('.mask-body').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await page.setViewportSize({ width: 1440, height: 900 })
    await click('효과 보기')
    await click('경로 적용')
    await page.locator('.mask-editor').waitFor({ state: 'detached' })
    await click('실행 취소')
    await layer.click()
    const client = new Client({ name: 'framecut-mask-check', version: '1.0' })
    async function call(name, args = {}) {
      const value = await client.callTool({ name, arguments: args })
      assert.ok(!value.isError, value.content[0].text)
      return JSON.parse(value.content[0].text)
    }
    let stats
    try {
      await client.connect(new StdioClientTransport({ command: process.execPath, args: ['scripts/mcp.mjs'] }))
      const { code } = await call('editor_pair')
      await click('MCP 연결')
      await page.getByLabel('일회용 코드').fill(code)
      await click('이 프로젝트 연결')
      await page.locator('.connected').waitFor()
      const ctx = await call('editor_context')
      const analysis = {
        type: 'trackMask',
        frame: 60,
        shape: 'none',
        region: { x: 46.88, y: 50, width: 13.5, height: 21.5 },
      }
      const { operations, tracking } = await call('editor_analyze', {
        projectId: ctx.projectId,
        revision: ctx.revision,
        clipId: ctx.clips.find((c) => c.lane === 'V2').id,
        analysis,
      })
      stats = tracking
      assert.equal(tracking.checked, 120)
      assert.deepEqual(
        operations[0].points.map((p) => [p.x, p.y]),
        points,
      )
      assert.equal((await call('editor_context')).revision, ctx.revision)
      await click('MCP 연결')
      await click('연결 해제')
      await click('닫기')
    } finally {
      await client.close()
    }
    await click('다시 실행')
    await page.locator('.saved[title="저장됨"]').waitFor()
    await page.reload()
    await layer.waitFor()
    await layer.click()
    await click('마스크 추적')
    assert.ok(await btn('양방향 추적').isDisabled())
    await click('닫기')
    const { output } = await render()
    const pixels = sampleFrames(output),
      source = sampleFrames(file)
    const ratios = Array.from({ length: 120 }, (_, f) => detail(pixels, f) / detail(source, f))
    const worst = Math.max(...ratios)
    assert.ok(worst < 0.25, String(worst))
    return { keys: points.length, worst, stats, frames: 120, restored: true, mcp: true }
  },
  [file],
)
