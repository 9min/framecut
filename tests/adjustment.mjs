import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { project } from './edit-kit.mjs'
await project('adjustment', async ({ page, click, key, jump, shot, input, render, folder }) => {
  await click('클립 B.mp4')
  await key('Delete')
  await jump(120)
  await key('s')
  await jump(30)
  await key('i')
  await jump(210)
  await key('o')
  await click('조정 레이어 추가 (Shift+L)')
  const layer = page.locator('.V2 .clip[data-adjustment=true]')
  await layer.waitFor()
  await click('흑백')
  const pixel = async (f, x = 0.35) => {
    await jump(f)
    return page
      .locator('.stage canvas')
      .evaluate(
        (c, x) => [...c.getContext('2d').getImageData(c.width * x, c.height * 0.68, 1, 1).data].slice(0, 3),
        x,
      )
  }
  const gray = (rgb) => Math.max(...rgb) - Math.min(...rgb) < 5
  const mono = await pixel(67)
  assert.ok(gray(mono), JSON.stringify(mono))
  await click('실행 취소')
  assert.equal(gray(await pixel(68)), false)
  await click('다시 실행')
  assert.ok(gray(await pixel(69)))
  await input('불투명도 값', 50)
  const half = await pixel(70)
  assert.ok(half[1] - half[0] > 40 && half[1] - half[0] < 56, JSON.stringify(half))
  await input('불투명도 값', 100)
  await page.locator('.grades summary').click()
  await input('왼쪽 자르기', 20)
  await page.getByLabel('LUT 파일').setInputFiles({
    name: 'Invert.cube',
    mimeType: 'text/plain',
    buffer: Buffer.from('LUT_3D_SIZE 2\n1 1 1\n0 1 1\n1 0 1\n0 0 1\n1 1 0\n0 1 0\n1 0 0\n0 0 0'),
  })
  await page.getByLabel('LUT 강도').waitFor()
  const inverted = await pixel(72)
  assert.ok(gray(inverted) && inverted[0] > 150, JSON.stringify(inverted))
  assert.equal(gray(await pixel(73, 0.1)), false)
  await click('트랙 관리')
  await click('영상 트랙 추가')
  await click('닫기')
  await jump(0)
  await click('B.mp4 미리보기')
  await page.getByLabel('대상 트랙').selectOption('V3')
  await click('덮어쓰기')
  await page.locator('.V3 .clip').waitFor()
  await input('크기 값', 24)
  const top = await pixel(98, 0.5)
  assert.ok(gray(top))
  await key('t')
  await page.getByLabel('자막 내용').fill('COLOR TEST')
  await click('라벨 자막 스타일')
  await layer.click()
  await jump(95)
  await shot()
  await page.waitForSelector('.saved[title="저장됨"]')
  await page.reload()
  await layer.waitFor()
  await click('프로젝트 메뉴')
  const dl = page.waitForEvent('download')
  await click('원본 포함 백업')
  const file = folder + '/adjustment.framecut'
  await (await dl).saveAs(file)
  await page.getByTestId('archive').setInputFiles(file)
  await page.locator('output').filter({ hasText: '프로젝트를 열었습니다' }).waitFor()
  const { output } = await render()
  const bytes = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', output, '-vf', 'scale=240:136:flags=area,format=rgb24', '-f', 'rawvideo', '-'],
    { maxBuffer: 45e6 },
  )
  const at = (f, x, y) => [
    ...bytes.subarray(((f * 136 + y) * 240 + x) * 3, ((f * 136 + y) * 240 + x) * 3 + 3),
  ]
  assert.equal(bytes.length, 300 * 136 * 240 * 3)
  for (let f = 0; f < 300; f++) {
    const active = f >= 30 && f < 210
    const mid = at(f, 84, 92),
      left = at(f, 24, 92),
      over = at(f, 120, 74)
    assert.equal(gray(mid) && mid[0] > 145, active, 'f ' + f + ' ' + mid)
    assert.ok(left[1] - left[0] > 64, 'crop ' + f + ' ' + left)
    assert.ok(over[0] - over[1] > 55, 'overlay ' + f + ' ' + over)
  }
  let labelPixels = 0
  for (let x = 75; x < 165; x++)
    for (let y = 111; y < 126; y++) {
      const [r, g, b] = at(98, x, y)
      if (g > 200 && g - r > 55 && b > 175) labelPixels++
    }
  assert.ok(labelPixels > 40, 'colored title ' + labelPixels)
  return { mono, half, inverted, frames: 300, crop: true, upper: at(98, 120, 74), labelPixels }
})
