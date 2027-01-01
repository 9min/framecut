import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'

await project('movie-proof', async ({ page, jump, key, click, btn, total, shot, folder }) => {
  let downloads = 0
  page.on('download', () => downloads++)
  await total(20)
  await jump(273)
  await key('i')
  await jump(345)
  await key('o')
  await key('e')
  await page.getByLabel('해상도', { exact: true }).selectOption('720')
  await page.getByLabel('내보내기 범위').selectOption('region')
  await page.getByLabel('출력 프레임 속도').selectOption('59.94')
  await click('대기열에 추가')
  await page.locator('dialog').waitFor({ state: 'hidden' })
  await key('Shift+e')
  await btn('1번 결과 확인').waitFor({ timeout: 30000 })
  await shot('-queue')
  await click('1번 결과 확인')
  const video = page.getByLabel('완성된 MP4')
  const position = page.getByLabel('출력 결과 위치')
  const url = await video.evaluate((v) => v.src)
  assert.ok(url.startsWith('blob:'))
  const samples = []
  async function check(frame, expected) {
    await page.waitForFunction((n) => {
      const v = document.querySelector('.proof-screen video')
      return (
        v?.readyState >= 2 &&
        v.paused &&
        !v.seeking &&
        Number(document.querySelector('.proof-strip input').value) === n
      )
    }, frame)
    const code = await video.evaluate((v) => {
      const canvas = document.createElement('canvas')
      canvas.width = v.videoWidth
      canvas.height = v.videoHeight
      const g = canvas.getContext('2d')
      g.drawImage(v, 0, 0)
      const pixels = g.getImageData(0, Math.floor((v.videoHeight * 10) / 135), v.videoWidth, 1).data
      let value = 0
      for (let i = 0; i < 10; i++)
        if (pixels[4 * Math.floor(((10 + 13.5 * i) * v.videoWidth) / 240) + 1] > 128) value |= 1 << i
      return value
    })
    assert.equal(code, expected, 'frame ' + frame)
    samples.push([frame, code])
  }
  await check(1, 273)
  await key('End')
  await check(144, 556)
  await key('Shift+ArrowLeft')
  await check(139, 554)
  await position.fill('54')
  await check(54, 299)
  await key('ArrowRight')
  await check(55, 512)
  await shot()
  await click('출력 반복')
  await click('출력 음소거')
  await page.getByLabel('출력 재생 속도').selectOption('2')
  assert.deepEqual(await video.evaluate((v) => [v.loop, v.muted, v.playbackRate]), [true, true, 2])
  await position.fill('130')
  await key('Space')
  await page.waitForFunction(() => {
    const v = document.querySelector('.proof-screen video')
    return !v.paused && v.currentTime < 1 && v.currentTime > 0.1
  })
  await key('Space')
  await btn('출력 재생').waitFor()
  await key('Home')
  await check(1, 273)
  await position.fill('56')
  await check(56, 512)
  assert.equal(downloads, 0)
  await click('여기서 편집')
  await page.waitForSelector('canvas[data-frame="300"]')
  assert.equal(
    await page.evaluate(async (u) => {
      try {
        await fetch(u)
        return true
      } catch {
        return false
      }
    }, url),
    false,
  )
  await click('클립 B.mp4')
  await key('Delete')
  await total(10)
  await key('Shift+e')
  await click('1번 결과 확인')
  await check(1, 273)
  assert.ok(await btn('여기서 편집').isDisabled())
  await page.setViewportSize({ width: 390, height: 740 })
  await shot('-small')
  assert.ok(await page.locator('dialog').evaluate((d) => d.scrollWidth <= d.clientWidth + 1))
  const saving = page.waitForEvent('download')
  await click('MP4 저장')
  await (await saving).saveAs(folder + '/movie-proof.mp4')
  await click('대기열')
  await btn('1번 결과 확인').waitFor()
  assert.equal(downloads, 1)
  return { samples, downloads, loop: true, staleProtected: true }
})
