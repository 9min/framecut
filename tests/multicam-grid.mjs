import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'
await project(
  'multicam-grid',
  async ({ page, click, key, input, shot }) => {
    const clips = page.locator('.V1 .clip')
    await clips.nth(3).waitFor()
    await clips.first().click()
    await click('멀티캠 편집')
    await click('카메라 추가')
    await click('카메라 추가')
    await input('3번 싱크', 3)
    await input('4번 싱크', 5)
    await page.getByLabel('멀티캠 위치').fill('31')
    await page.locator('.cam-grid canvas[data-frame="31"]').waitFor()
    for (const [camera, code] of [
      [2, 543],
      [3, 34],
      [4, 548],
    ]) {
      await key(String(camera))
      const found = await page.locator('canvas[data-camera="' + camera + '"]').evaluate((canvas) => {
        const ctx = canvas.getContext('2d')
        let result = 0
        for (let bit = 0; bit < 10; bit++)
          if (ctx.getImageData(20 + bit * 27, 20, 1, 1).data[0] > 200) result += 2 ** bit
        return result
      })
      assert.equal(found, code)
    }
    await page.getByLabel('멀티캠 위치').fill('223')
    await page.locator('.cam-grid canvas[data-frame="223"]').waitFor()
    await key('1')
    await shot()
    await click('타임라인에 적용')
    assert.equal(await clips.count(), 6)
    return { angles: 4, readback: [543, 34, 548] }
  },
  ['A', 'B', 'A', 'B'],
)
