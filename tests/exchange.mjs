import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'
await project('exchange', async ({ page, click, jump, key, total, folder, shot }) => {
  await total(20)
  await jump(90)
  await key('i')
  await jump(150)
  await key('o')
  await click('리플 삭제 (Shift+Delete)')
  await total(18)
  await jump(180)
  await key('m')
  const open = async () => {
    await click('프로젝트 메뉴')
    await click('다른 편집기와 교환')
  }
  await open()
  await shot()
  async function save(fmt) {
    const dl = page.waitForEvent('download')
    await click(fmt + ' 컷 목록 저장')
    const dest = folder + '/cuts.' + fmt.toLowerCase()
    await (await dl).saveAs(dest)
    return dest
  }
  const a = await save('OTIO'),
    b = await save('EDL')
  for (const file of [a, b]) {
    if (file === b) await open()
    await page.getByLabel('컷 목록 파일').setInputFiles(file)
    await page.locator('dialog').waitFor({ state: 'hidden' })
    await page.waitForSelector('.saved[title="저장됨"]')
    await page.reload()
    await total(18)
    const starts = await page
      .locator('.V1 .clip')
      .evaluateAll((q) => q.map((el) => +el.dataset.start).sort((x, y) => x - y))
    assert.deepEqual(starts, [0, 90, 240])
    assert.equal(await page.locator('.marker').count(), file === a ? 1 : 0)
  }
  return { edl: 3, otio: 3, frames: 540 }
})
