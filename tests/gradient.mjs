import { project } from './edit-kit.mjs'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
await project(
  'gradient',
  async ({ page, click, jump, key, input, shot, render }) => {
    await click('클립 B.mp4')
    await key('Delete')
    await click('클립 A.mp4')
    await input('길이 초', 2)
    await jump(9)
    await key('Shift+l')
    const layer = page.locator('.V2 .clip[data-adjustment=true]')
    await layer.waitFor()
    const values = async (f, y = 0.73) => {
      await jump(f)
      return page.locator('.stage canvas').evaluate((c, y) => {
        const ctx = c.getContext('2d')
        return [0.05, 0.25, 0.5, 0.75, 0.95].map((x) => {
          const [r, g] = ctx.getImageData(c.width * x, c.height * y, 1, 1).data
          return g - r
        })
      }, y)
    }
    const select = page.getByLabel('그라데이션 마스크', { exact: true })
    const open = async () => {
      if (!(await select.isVisible())) await page.locator('.grades summary').click()
      await page.locator('.gradient-control').evaluate((e) => e.scrollIntoView({ block: 'center' }))
    }
    await click('비네팅')
    const radial = await values(10, 0.51)
    assert.ok(radial[2] > 80 && radial[0] < 65 && radial[1] > radial[0] + 15, radial.join('/'))
    await open()
    assert.equal(await select.inputValue(), 'radial')
    await shot('-radial')
    await click('흑백')
    await select.selectOption('linear')
    await open()
    const panel = page.locator('.gradient-control>svg')
    const point = async (a, b, x, y) => {
      const box = await panel.boundingBox()
      const move = (u, v) =>
        page.mouse.move(box.x + (box.width * u) / 100, box.y + (box.height * v) / 100, { steps: 5 })
      await move(a, b)
      await page.mouse.down()
      await move(x, y)
      await page.mouse.up()
    }
    await point(50, 12, 10, 50)
    await point(50, 65, 90, 50)
    const read = async (label) =>
      Number(await page.getByLabel('그라데이션 ' + label, { exact: true }).inputValue())
    assert.ok(Math.abs((await read('시작 X')) - 10) <= 1)
    assert.ok(Math.abs((await read('끝 X')) - 90) <= 1)
    const up = (v) => v[0] < 8 && v[1] > 8 && v[1] < 30 && v[2] > 35 && v[2] < 60 && v[3] > 62 && v[4] > 80
    const linear = await values(11)
    assert.ok(up(linear), linear.join('/'))
    const reverse = page.getByLabel('그라데이션 반전')
    await reverse.check()
    const down = await values(12)
    assert.ok(up(down.slice().reverse()), down.join('/'))
    await click('실행 취소')
    assert.ok(up(await values(13)))
    await page.locator('.saved[title="저장됨"]').waitFor()
    await page.reload()
    await layer.click()
    await open()
    assert.equal(await select.inputValue(), 'linear')
    await shot()
    await click('편집 명령')
    await page.getByLabel('편집 지시').fill('다각형 마스크 12,10 85,10 85,90 12,90')
    await click('변경 미리보기')
    await click('한 번에 적용')
    await click('명령 닫기')
    const combined = await values(15)
    const match = (v) => v[0] > 80 && up([0, ...v.slice(1)])
    assert.ok(match(combined), combined.join('/'))
    await click('트랙 관리')
    await click('영상 트랙 추가')
    await click('닫기')
    await jump(0)
    await click('B.mp4 미리보기')
    await page.getByLabel('대상 트랙').selectOption('V3')
    await click('덮어쓰기')
    await page.locator('.V3 .clip').waitFor()
    await input('길이 초', 2)
    await input('크기 값', 26)
    await jump(0)
    await key('t')
    await page.getByLabel('자막 내용').fill('COLOR TEST')
    await click('라벨 자막 스타일')
    await input('길이 초', 2)
    const { output } = await render()
    const img = execFileSync(
      'ffmpeg',
      ['-v', 'error', '-i', output, '-vf', 'scale=480:270:flags=area,format=rgb24', '-f', 'rawvideo', '-'],
      { maxBuffer: 32e6 },
    )
    assert.equal(img.length, 60 * 480 * 270 * 3)
    for (let f = 0; f < 60; f++) {
      const sample = [24, 120, 240, 360, 456].map((x) => {
        const pos = ((270 * f + 197) * 480 + x) * 3
        return img[pos + 1] - img[pos]
      })
      assert.ok(match(sample), JSON.stringify({ f, sample }))
      const top = ((270 * f + 145) * 480 + 240) * 3
      assert.ok(img[top] - img[top + 1] > 55, 'top track changed at ' + f)
    }
    let labelPixels = 0
    for (let y = 221; y < 250; y++)
      for (let x = 145; x < 335; x++) {
        const i = ((270 * 20 + y) * 480 + x) * 3
        if (img[i + 1] > 200 && img[i + 1] - img[i] > 55 && img[i + 2] > 175) labelPixels++
      }
    assert.ok(labelPixels > 120, 'title lost color')
    await layer.click()
    await key('Delete')
    await click('클립 A.mp4')
    await open()
    await select.selectOption('linear')
    await input('그라데이션 시작 X', 10)
    await input('그라데이션 시작 Y', 50)
    await input('그라데이션 끝 X', 90)
    await input('그라데이션 끝 Y', 50)
    const clip = await values(22)
    assert.ok(up(clip.slice().reverse()), clip.join('/'))
    return { radial, linear, down, combined, clip, frames: 60, labelPixels }
  },
  ['A', 'B'],
)
