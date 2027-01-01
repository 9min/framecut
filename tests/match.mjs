import { project } from './edit-kit.mjs'
import assert from 'node:assert/strict'
await project('match', async ({ page, click, key, jump, shot, total, input }) => {
  const read = async (expected) => {
    const video = page.locator('dialog video')
    await video.waitFor()
    await page.waitForFunction((f) => {
      const el = document.querySelector('dialog video')
      // Chrome can advertise HAVE_CURRENT_DATA at t=0 while drawImage is still transparent.
      return (
        el &&
        !el.seeking &&
        el.readyState >= 2 &&
        el.getVideoPlaybackQuality().totalVideoFrames > 0 &&
        Math.abs(el.currentTime - f / 30) < 0.001
      )
    }, expected % 512)
    const { code, alpha } = await video.evaluate((v) => {
      const c = document.createElement('canvas')
      c.width = 240
      c.height = 135
      const g = c.getContext('2d')
      g.drawImage(v, 0, 0, 240, 135)
      let n = 0
      for (let i = 0; i < 10; i++)
        if (g.getImageData(10 + Math.round(i * 13.5), 10, 1, 1).data[1] > 128) n += 1 << i
      return { code: n, alpha: g.getImageData(130, 90, 1, 1).data[3] }
    })
    assert.equal(alpha, 255, '원본 프레임을 디코딩하지 못했습니다.')
    assert.equal(code, expected)
    assert.equal(await page.getByLabel('원본 탐색').inputValue(), String(expected % 512))
    return code
  }
  await click('A.mp4 미리보기')
  await input('원본 시작 프레임', 30)
  await input('원본 끝 프레임', 64)
  await click('닫기')
  await click('클립 A.mp4')
  await page.locator('.retime summary').click()
  await click('2×')
  await page.getByLabel('역재생', { exact: true }).check()
  await click('속도 적용')
  await total(15)
  const checked = []
  await jump(105)
  await key('Shift+f')
  checked.push(await read(89))
  assert.equal(await page.getByLabel('원본 시작 프레임').inputValue(), '30')
  assert.equal(await page.getByLabel('원본 끝 프레임').inputValue(), '64')
  await shot()
  await key('ArrowLeft')
  await read(88)
  await click('찾은 원본 프레임으로 돌아가기')
  await read(89)
  await click('닫기')
  await jump(149)
  await click('원본 프레임 찾기 (Shift+F)')
  checked.push(await read(1))
  await click('닫기')
  await jump(150)
  await key('Shift+f')
  checked.push(await read(512))
  await click('닫기')
  await jump(291)
  await key('Shift+f')
  checked.push(await read(512 + 141))
  await click('닫기')
  await jump(430)
  await click('A.mp4 미리보기')
  await read(30)
  await key('Shift+r')
  await page.getByText(/사용 위치 없음/).waitFor()
  await key('ArrowRight')
  await read(31)
  await click('타임라인에서 찾기 (Shift+R)')
  await page.locator('.source-uses > button').waitFor()
  await shot('-uses')
  await page.locator('.source-uses > button').click()
  await page.waitForSelector('.stage canvas[data-frame="134"]')
  assert.equal(await page.locator('.V1 .clip.selected').count(), 1)
  await key('Shift+f')
  await read(31)
  await key('ArrowRight')
  await key('ArrowRight')
  await read(33)
  await key('Shift+r')
  await page.waitForSelector('.stage canvas[data-frame="133"]')
  return { checked, sourceRangePreserved: true, locations: [134, 133] }
})
