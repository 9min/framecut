import { project } from './edit-kit.mjs'
import assert from 'node:assert/strict'

await project('promote-color', async ({ page, click, jump, key, shot }) => {
  const saved = () => page.locator('.saved[title="저장됨"]').waitFor()
  await saved()
  await page.evaluate(async () => {
    const { restore, save } = await import('/src/store.ts')
    const { clip, edit } = await import('/src/model.ts')
    const { parseCube } = await import('/src/grade.ts')
    const { project: p, revision } = await restore()
    const rows = ['LUT_3D_SIZE 2']
    for (let b = 0; b <= 1; b++)
      for (let g = 0; g <= 1; g++) for (let r = 0; r <= 1; r++) rows.push([b, g, r].join(' '))
    const look = parseCube('Cool.cube', rows.join('\n'))
    p.looks = [look]
    const base = { len: 30, x: 2, scale: 115, angle: 4 }
    const a = {
      ...clip(p.assets[0], 0),
      ...base,
      temperature: -8,
      brightness: 95,
      tint: 5,
      grade: { look: look.id, amount: 83, matte: 'round', feather: 8 },
    }
    const b = { ...clip(p.assets[0], 30), ...base, grade: { matte: 'round', feather: 8 } }
    p.clips = [a, b]
    const project = edit(p, { type: 'saveColorPreset', id: a.id, name: '산바람' })
    await save({ project, revision: revision + 1, selection: a.id, head: 10 }, {})
  })
  await page.reload()
  await page.waitForSelector('.stage canvas[data-frame="10"]')
  const frame = async (f) => {
    await jump(f)
    return page.locator('.stage canvas').evaluate((c) => {
      const output = new OffscreenCanvas(128, 72).getContext('2d')
      output.drawImage(c, 0, 0, 128, 72)
      return [...output.getImageData(0, 0, 128, 72).data]
    })
  }
  const other = await frame(40),
    before = await frame(10)
  assert.notDeepEqual(before, other)
  await click('색상 프리셋')
  await click('원본 전체')
  await click('산바람 LUT')
  await page.getByText(/같은 보정이 두 번/).waitFor()
  const move = page.getByLabel('현재 컷의 보정을 원본으로 옮기기')
  assert.ok(!(await move.isChecked()))
  await move.check()
  await page.getByText(/이 컷에서만 같은 보정을/).waitFor()
  await page.locator('.preset-image[aria-busy=false] canvas[aria-label="적용 후"]').waitFor()
  await shot()
  await page.setViewportSize({ width: 390, height: 740 })
  assert.ok(await page.locator('dialog').evaluate((d) => d.scrollWidth <= d.clientWidth + 1))
  await click('원본으로 옮기기')
  await page.setViewportSize({ width: 1440, height: 900 })
  await saved()
  const p = await page.evaluate(async () => (await (await import('/src/store.ts')).restore()).project)
  assert.equal(p.assets[0].sourceColor.lut.amount, 83)
  assert.equal(p.clips[0].temperature, 0)
  assert.deepEqual(p.clips[0].grade, { matte: 'round', feather: 8 })
  assert.equal(p.clips[0].angle, 4)
  assert.deepEqual(await frame(40), before)
  assert.deepEqual(await frame(10), before)
  await key('Control+z')
  assert.deepEqual(await frame(40), other)
  assert.deepEqual(await frame(10), before)
  return { pixels: before.length / 4, lut: 83, identical: true, undo: true }
})
