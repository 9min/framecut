import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'
import { execFileSync } from 'node:child_process'
await project(
  'overlay',
  async ({ page, click, key, jump, shot, render }) => {
    await click('클립 A.mp4')
    await key('h')
    await key('f')
    const box = page.locator('.program-box')
    await box.waitFor()
    const r = await box.boundingBox()
    const drag = async (x, y, dx, dy) => {
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + dx, y + dy, { steps: 8 })
      await page.mouse.up()
    }
    await drag(r.x + r.width / 2, r.y + r.height / 2, r.width * 0.12, 0)
    assert.ok(Math.abs(+(await page.getByLabel('위치 X').inputValue()) - 12) < 0.3)
    await click('실행 취소')
    assert.equal(+(await page.getByLabel('위치 X').inputValue()), 0)
    const handle = await page.getByLabel('오른쪽 위 크기 핸들').boundingBox()
    await drag(handle.x + 5, handle.y + 5, -r.width * 0.15, r.height * 0.15)
    const size = +(await page.getByLabel('크기 값', { exact: true }).inputValue())
    assert.ok(size > 68 && size < 72, String(size))
    await click('실행 취소')
    await key('f')
    async function add(f, text) {
      await jump(f)
      await key('t')
      await page.getByLabel('자막 내용').fill(text)
      await page.getByLabel('자막 내용').blur()
    }
    await add(0, 'Framecut')
    await add(150, '빙하의 아침')
    await click('라벨 자막 스타일')
    await click('모든 자막에 스타일과 크기 적용')
    await click('자막 초기화')
    assert.equal(await page.getByLabel('자막 내용').inputValue(), '빙하의 아침')
    await click('실행 취소')
    await key('f')
    const caption = await box.boundingBox()
    await drag(caption.x + caption.width / 2, caption.y + caption.height / 2, 0, -0.37 * r.height)
    assert.ok(Math.abs(+(await page.getByLabel('위치 Y').inputValue())) < 0.5)
    await page.waitForTimeout(180)
    await shot()
    const { output } = await render()
    const raw = execFileSync('ffmpeg', [
      '-v',
      'error',
      '-i',
      output,
      '-vf',
      "select='eq(n,30)+eq(n,120)+eq(n,180)',scale=320:180:flags=area,format=rgb24",
      '-fps_mode',
      'passthrough',
      '-f',
      'rawvideo',
      'pipe:1',
    ])
    const labels = []
    for (let f = 0; f < 3; f++) {
      let sum = 0,
        n = 0
      for (let y = 0; y < 180; y++)
        for (let x = 0; x < 320; x++) {
          const j = ((f * 180 + y) * 320 + x) * 3
          if (
            Math.abs(raw[j] - 128) < 10 &&
            Math.abs(raw[j + 1] - 235) < 10 &&
            Math.abs(raw[j + 2] - 208) < 10
          ) {
            sum += y
            n++
          }
        }
      labels.push({ y: n ? sum / n : 0, n })
    }
    assert.ok(
      labels[0].n > 100 &&
        labels[0].y > 145 &&
        labels[1].n === 0 &&
        labels[2].n > 100 &&
        Math.abs(labels[2].y - 90) < 3,
      JSON.stringify(labels),
    )
    return { scale: size, labels, undo: true }
  },
  ['A'],
)
