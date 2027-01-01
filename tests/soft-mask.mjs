import { project } from './edit-kit.mjs'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
await project(
  'soft-mask',
  async ({ page, click, jump, key, shot, input, render }) => {
    await click('클립 A.mp4')
    await input('길이 초', 2)
    await jump(12)
    await key('Shift+l')
    await page.locator('.V2 .clip[data-adjustment=true]').waitFor()
    await click('흑백')
    const open = async () => {
      if (!(await page.getByLabel('마스크 페더').isVisible())) await page.locator('.grades summary').click()
    }
    const inverse = page.getByLabel('마스크 반전', { exact: true })
    const scan = async (f) => {
      await jump(f)
      return page.locator('.stage canvas').evaluate((c) => {
        const ctx = c.getContext('2d')
        return [0.1, 0.275, 0.3, 0.325, 0.65].map((x) => {
          const [r, g] = ctx.getImageData(Math.round(x * c.width), c.height * 0.7, 1, 1).data
          return g - r
        })
      })
    }
    const down = (values) =>
      values[0] > 75 &&
      values[1] > values[2] + 12 &&
      values[2] > 34 &&
      values[2] < 60 &&
      values[3] < values[2] - 12 &&
      values[4] < 6
    const up = (values) => down(values.slice().reverse())
    await open()
    await input('왼쪽 자르기', 30)
    await input('마스크 페더', 54)
    const inside = await scan(15)
    assert.ok(down(inside), inside.join('/'))
    await inverse.check()
    const outside = await scan(16)
    assert.ok(up(outside), outside.join('/'))
    await click('실행 취소')
    assert.ok(down(await scan(17)))
    await click('다시 실행')
    await page.locator('.saved[title="저장됨"]').waitFor()
    await page.reload()
    await page.locator('.V2 .clip').click()
    await open()
    assert.equal(await page.getByLabel('마스크 페더').inputValue(), '54')
    assert.ok(await inverse.isChecked())
    await page.locator('.mask-edge').scrollIntoViewIfNeeded()
    await shot()
    const { output } = await render()
    const decoded = execFileSync(
      'ffmpeg',
      ['-v', 'error', '-i', output, '-vf', 'scale=480:270:flags=area,format=rgb24', '-f', 'rawvideo', '-'],
      { maxBuffer: 32e6 },
    )
    assert.equal(decoded.length, 60 * 480 * 270 * 3)
    const rows = []
    for (let f = 0; f < 60; f++) {
      const values = [48, 132, 144, 156, 312].map((x) => {
        const o = ((f * 270 + 189) * 480 + x) * 3
        return decoded[o + 1] - decoded[o]
      })
      assert.ok(up(values), JSON.stringify({ f, values }))
      rows.push(values)
    }
    await input('마스크 페더', 0)
    const hard = await scan(18)
    assert.ok(hard[1] < 5 && hard[3] > 75, hard.join('/'))
    await page.locator('.V2 .clip').click()
    await key('Delete')
    await click('클립 A.mp4')
    await open()
    await input('왼쪽 자르기', 30)
    await input('마스크 페더', 54)
    const clip = await scan(21)
    assert.ok(up(clip), clip.join('/'))
    await inverse.check()
    const cutout = await scan(22)
    assert.ok(down(cutout), cutout.join('/'))
    await shot('-clip')
    return { inside, outside, hard, clip, cutout, frames: rows.length, edge: rows[0] }
  },
  ['A'],
)
