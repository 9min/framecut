import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'
await project(
  'gradient-handles',
  async ({ page, key, click, btn, input, jump, shot }) => {
    await click('클립 A.mp4')
    await input('길이 초', 2)
    await jump(0)
    await key('Shift+l')
    await page.locator('.V2 .clip').waitFor()
    await click('흑백')
    const menu = page.getByLabel('그라데이션 마스크', { exact: true })
    if (!(await menu.isVisible())) await page.locator('.grades summary').click()
    await menu.selectOption('linear')
    const read = async (name) =>
      Number(await page.getByLabel('그라데이션 ' + name, { exact: true }).inputValue())
    const values = () => Promise.all(['시작 X', '시작 Y', '끝 X', '끝 Y'].map(read))
    const start = btn('그라데이션 시작점 이동'),
      end = btn('그라데이션 끝점 이동')
    const close = (got, want) =>
      got.forEach((n, i) => assert.ok(Math.abs(n - want[i]) < 0.45, JSON.stringify({ got, want })))
    const center = async (el) => {
      const r = await el.boundingBox()
      return [r.x + r.width / 2, r.y + r.height / 2]
    }
    const pixel = () =>
      page.locator('.stage canvas').evaluate((c) => {
        const [r, g] = c.getContext('2d').getImageData(c.width * 0.26, c.height * 0.53, 1, 1).data
        return g - r
      })
    const frames = () =>
      page.evaluate(
        () =>
          new Promise((ok) =>
            requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => ok()))),
          ),
      )
    await key('f')
    await start.waitFor()
    const r = await page.locator('.gradient-handles').boundingBox()
    const drag = async ([x, y], dx, dy, complete = true) => {
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + dx, y + dy, { steps: 8 })
      if (complete) await page.mouse.up()
      await frames()
    }
    const initial = await values()
    close(initial, [50, 12, 50, 65])
    const before = await pixel()
    await drag(await center(end), 0, r.height * 0.27, false)
    const during = await pixel()
    close(await values(), [50, 12, 50, 92])
    await key('Escape')
    await page.mouse.up()
    await frames()
    close(await values(), initial)
    const after = await pixel()
    assert.ok(
      before - during >= 12 && Math.abs(before - after) < 3,
      JSON.stringify({ before, during, after }),
    )
    await drag(await center(start), r.width * 0.1, r.height * 0.11)
    close(await values(), [60, 23, 50, 65])
    await click('실행 취소')
    close(await values(), initial)
    await drag(await center(start), 0, r.height * 0.53)
    close(await values(), initial)
    await page.locator('.gradient-handles [role=alert]').waitFor()
    const line = page.getByLabel('그라데이션 두 점 함께 이동')
    await drag(await center(line), -r.width * 0.18, r.height * 0.15)
    close(await values(), [32, 27, 32, 80])
    await shot()
    const moved = await values()
    await click('그라데이션 키 추가')
    await jump(30)
    await start.press('ArrowRight')
    await end.press('Shift+ArrowUp')
    close(await values(), [33, 27, 32, 75])
    await click('이전 그라데이션 키')
    close(await values(), moved)
    await jump(15)
    close(await values(), [32.5, 27, 32, 77.5])
    await click('클립 A.mp4')
    await input('회전 값', 90)
    await input('크기 값', 50)
    if (!(await menu.isVisible())) await page.locator('.grades summary').click()
    await menu.selectOption('radial')
    await start.waitFor()
    await drag(await center(start), r.height * 0.05, r.width * 0.05)
    const rotated = await values()
    close(rotated, [60, 40, 95, 80])
    await shot('-rotate')
    await key('f')
    await start.waitFor({ state: 'hidden' })
    return { initial, before, during, after, moved, rotated }
  },
  ['A'],
)
