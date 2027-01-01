import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'
await project('tracks', async ({ page, btn, click, total, key, input, jump, shot, render, folder }) => {
  await total(20)
  await click('클립 B.mp4')
  await key('Delete')
  await total(10)
  const open = () => click('트랙 관리')
  const close = () => click('닫기')
  const row = (lane) => page.locator('[data-lane="' + lane + '"]')
  const order = () => page.locator('.lane').evaluateAll((rows) => rows.map((r) => r.dataset.lane))
  await open()
  await click('영상 트랙 추가')
  await click('영상 트랙 추가')
  await click('오디오 트랙 추가')
  await input('V3 이름', '인서트')
  await input('A2 이름', '대사')
  await page.locator('dialog').getByLabel('V2 잠금').click()
  assert.ok(await btn('V3 아래로').isDisabled())
  await page.locator('dialog').getByLabel('V2 잠금').click()
  await shot('-panel')
  await close()
  for (const [file, lane] of [
    ['B', 'V2'],
    ['A', 'V3'],
  ]) {
    await jump(0)
    await click(file + '.mp4 미리보기')
    await page.getByLabel('대상 트랙').selectOption(lane)
    await click('덮어쓰기')
    await row(lane).locator('.clip').waitFor()
  }
  const pixel = async (f) => {
    await jump(f)
    return page
      .locator('.stage canvas')
      .evaluate((c) =>
        [...c.getContext('2d').getImageData(0.4 * c.width, 0.7 * c.height, 1, 1).data].slice(0, 3),
      )
  }
  const top = await pixel(41)
  assert.ok(top[1] > top[0], JSON.stringify(top))
  await open()
  assert.ok(await btn('V2 삭제').isDisabled())
  await click('V2 위로')
  await close()
  const second = await pixel(42)
  assert.ok(second[0] > second[1], JSON.stringify(second))
  await key('Meta+z')
  assert.equal((await order())[1], 'V3')
  await key('Meta+Shift+z')
  await page.waitForSelector('.saved[title="저장됨"]')
  await page.reload()
  await row('V3').locator('.clip').waitFor()
  assert.deepEqual(await order(), ['T1', 'V2', 'V3', 'V1', 'A1', 'A2'])
  assert.match(await row('V3').innerText(), /인서트/)
  assert.deepEqual(await pixel(43), second)
  await shot()
  await click('프로젝트 메뉴')
  const dl = page.waitForEvent('download')
  await click('원본 포함 백업')
  const backup = folder + '/tracks.framecut'
  await (await dl).saveAs(backup)
  await click('프로젝트 메뉴')
  await page.locator('dialog').getByRole('button', { name: '새 프로젝트', exact: true }).click()
  await row('V3').waitFor({ state: 'detached' })
  await page.getByTestId('archive').setInputFiles(backup)
  await row('V3').locator('.clip').waitFor()
  assert.deepEqual(await order(), ['T1', 'V2', 'V3', 'V1', 'A1', 'A2'])
  assert.match(await row('A2').innerText(), /대사/)
  assert.deepEqual(await pixel(44), second)
  await click('프로젝트 메뉴')
  await click('다른 편집기와 교환')
  const otio = page.waitForEvent('download')
  await click('OTIO 컷 목록 저장')
  await (await otio).saveAs(folder + '/tracks.otio')
  await close()
  const { at, codes } = await render()
  assert.equal(codes.length, 300)
  const gray = at(42, 96, 94)
  const predicted = second[0] * 0.299 + second[1] * 0.587 + second[2] * 0.114
  assert.ok(Math.abs(gray - predicted) < 18, JSON.stringify({ gray, predicted }))
  return { order: await order(), top, second, gray, frames: codes.length }
})
