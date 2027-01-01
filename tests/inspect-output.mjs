import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { project } from './edit-kit.mjs'
import { sixtySource } from './sixty-fixture.mjs'
const source = sixtySource('inspect')
const rates = [
  [23.976, 24000, 1001],
  [24, 24, 1],
  [25, 25, 1],
  [29.97, 30000, 1001],
  [30, 30, 1],
  [50, 50, 1],
  [59.94, 60000, 1001],
  [60, 60, 1],
]
await project(
  'inspect-output',
  async ({ page, key, jump, click, btn, input, shot, folder }) => {
    await jump(49)
    await key('s')
    await page.locator('.V1 .clip').nth(1).waitFor()
    await key('Control+a')
    await click('시퀀스 중첩')
    await page.getByLabel('시퀀스 이름').fill('소스 60p')
    await click('중첩 만들기')
    await page.locator('.clip[data-sequence]').waitFor()
    await jump(11)
    await key('i')
    await jump(98)
    await key('o')
    let inspected = 0
    const edit = page.getByLabel('출력 프레임 속도')
    const range = page.getByLabel('출력 확인 위치')
    const picture = (n) => page.locator('.check-canvas canvas[data-output="' + n + '"]')
    async function read(n) {
      const code = await picture(n).evaluate((canvas) => {
        const g = canvas.getContext('2d')
        const pixels = g.getImageData(0, Math.floor((canvas.height * 10) / 135), canvas.width, 1).data
        let value = 0
        for (let i = 0; i < 10; i++)
          if (pixels[4 * Math.floor(((10 + 13.5 * i) * canvas.width) / 240) + 1] > 128) value |= 1 << i
        return value
      })
      inspected++
      return code
    }
    await click('내보내기')
    await page.getByLabel('해상도', { exact: true }).selectOption('720')
    await page.getByLabel('내보내기 범위').selectOption('region')
    assert.equal(await page.locator('.check-canvas').count(), 0)
    await click('출력 프레임 확인')
    let exported
    for (const [fps, num, den] of rates) {
      await edit.selectOption(String(fps))
      const len = Math.ceil((87 * num) / (30 * den))
      const expected = (i) => 22 + Math.floor((i * 60 * den) / num)
      assert.equal(+(await range.getAttribute('max')), len)
      await input('출력 프레임 번호', Math.floor(len / 2) + 1)
      await click('첫 출력 프레임')
      assert.equal(await read(1), 22)
      assert.ok(await btn('이전 출력 프레임').isDisabled())
      const points = []
      for (let i = 1; i < 4; i++) {
        await click('다음 출력 프레임')
        points.push([i, await read(i + 1)])
      }
      const cut = Math.floor((38 * num) / (30 * den))
      await input('출력 프레임 번호', cut + 1)
      points.push([cut, await read(cut + 1)])
      await click('다음 출력 프레임')
      points.push([cut + 1, await read(cut + 2)])
      await click('이전 출력 프레임')
      assert.equal(await read(cut + 1), expected(cut))
      if (fps === 59.94) {
        await shot()
        await page.setViewportSize({ width: 390, height: 650 })
        await page.locator('.check-picture').evaluate((el) => el.scrollIntoView({ block: 'center' }))
        assert.ok(await page.locator('.export-body').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
        await shot('-narrow')
        await page.setViewportSize({ width: 1440, height: 900 })
        exported = points
      }
      await click('마지막 출력 프레임')
      points.push([len - 1, await read(len)])
      assert.ok(await btn('다음 출력 프레임').isDisabled())
      for (const [i, n] of points) assert.equal(n, expected(i), JSON.stringify({ fps, i, n }))
    }
    await edit.selectOption('59.94')
    await range.evaluate((el) => {
      const assign = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      for (let i = 1; i < 130; i++) {
        assign.call(el, String(i))
        el.dispatchEvent(new Event('input', { bubbles: true }))
      }
    })
    assert.equal(await read(129), 22 + Math.floor((128 * 1001) / 1000))
    const pending = page.waitForEvent('download', { timeout: 40000 })
    await click('MP4로 저장')
    const path = folder + '/inspect-output.mp4'
    await (await pending).saveAs(path)
    const pix = execFileSync(
      'ffmpeg',
      ['-v', 'error', '-i', path, '-vf', 'scale=240:135:flags=area,format=gray', '-f', 'rawvideo', 'pipe:1'],
      { maxBuffer: 16 * 1024 * 1024 },
    )
    assert.equal(pix.length, 174 * 240 * 135)
    for (const [f, code] of exported) {
      let actual = 0
      for (let i = 0; i < 10; i++)
        if (pix[(f * 135 + 10) * 240 + 10 + Math.round(i * 13.5)] > 128) actual |= 1 << i
      assert.equal(actual, code, JSON.stringify({ f, actual, code }))
    }
    await jump(10)
    await key('t')
    await page.locator('.T1 .clip').first().waitFor()
    await click('내보내기')
    await page.getByLabel('영상의 자막').selectOption('batch')
    await page.getByLabel('현재 자막 제외 · MP4').check()
    await click('출력 프레임 확인')
    await input('출력 프레임 번호', 30)
    const caption = async () =>
      picture(30).evaluate((c) => {
        const pixels = c.getContext('2d').getImageData(0, c.height * 0.52, c.width, c.height * 0.48).data
        let total = 0
        for (let i = 0; i < pixels.length; i += 4)
          if (pixels[i] > 202 && pixels[i + 1] > 202 && pixels[i + 2] > 202) total++
        return total
      })
    const languages = page.getByLabel('확인할 자막')
    await languages.selectOption('T1')
    const white = await caption()
    await languages.selectOption('clean')
    const clean = await caption()
    assert.ok(white > clean + 20, JSON.stringify({ white, clean }))
    await languages.selectOption('T1')
    assert.equal(await caption(), white)
    await click('닫기')
    return { inspected, rates: rates.length, exported, frames: 174, white, clean }
  },
  [source],
)
