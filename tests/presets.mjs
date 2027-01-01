import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { project } from './edit-kit.mjs'
const files = ['public/demo/15708456.mp4', 'public/demo/15448879.mp4']
await project(
  'presets',
  async ({ page, btn, click, input, jump, shot, folder }) => {
    const a = '클립 15708456.mp4',
      b = '클립 15448879.mp4',
      name = '오후의 능선'
    const saved = async () => {
      await page.locator('.saved[title="저장됨"]').waitFor()
      return page.evaluate(async () => {
        const { restore } = await import('/src/store.ts')
        const { project } = await restore()
        return project
      })
    }
    const read = async (selector) =>
      page.locator(selector).evaluate((canvas) => {
        const buffer = document.createElement('canvas')
        buffer.width = 32
        buffer.height = 18
        const ctx = buffer.getContext('2d')
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(canvas, 0, 0, 32, 18)
        return Array.from(ctx.getImageData(0, 0, 32, 18).data)
      })
    const frame = async () => {
      await page.locator('.preset-image canvas[aria-label="적용 후"]').waitFor({ state: 'visible' })
      return read('.preset-image canvas')
    }
    const diff = (l, r) => l.reduce((n, v, i) => n + Math.abs(v - r[i]), 0) / l.length
    await click(a)
    await page.locator('.tone summary').click()
    await input('색온도 값', 38)
    await input('노출 값', 0.5)
    await input('밝은 영역 값', -28)
    await page.locator('.grades summary').click()
    await page
      .getByLabel('LUT 파일')
      .setInputFiles({
        name: 'Apricot.cube',
        mimeType: 'text/plain',
        buffer: Buffer.from(
          'LUT_3D_SIZE 2\n0 0 0.1\n1 0 0\n0 1 0\n1 1 0\n0 0 0.83\n1 0 1\n0.1 1 1\n1 0.98 0.94',
        ),
      })
    await input('LUT 강도', 72)
    await click('색상 프리셋')
    await page.getByLabel('새 프리셋 이름').fill(name)
    await click('프리셋 저장')
    await frame()
    await click('닫기')
    const first = await saved()
    assert.equal(first.colorPresets[0].lut.amount, 72)
    await page.reload()
    await click(a)
    await click('색상 프리셋')
    await click(name + ' LUT')
    const promise = page.waitForEvent('download')
    await click('프리셋 파일 저장')
    const dl = await promise
    const target = folder + '/' + dl.suggestedFilename()
    await dl.saveAs(target)
    const raw = readFileSync(target, 'utf8')
    assert.ok(!raw.includes(first.id) && !raw.includes(first.clips[0].id) && !raw.includes('mp4'))
    const data = JSON.parse(raw)
    assert.equal(data.values.temperature, 38)
    assert.equal(data.lut.amount, 72)
    await click('프리셋 삭제')
    await click('삭제 확인')
    await click('닫기')
    const afterDelete = await saved()
    assert.deepEqual(afterDelete.clips, first.clips)
    assert.equal(afterDelete.colorPresets.length, 0)
    await click('프로젝트 메뉴')
    await page.locator('dialog').getByRole('button', { name: '새 프로젝트', exact: true }).click()
    await page.locator('input[type=file][multiple]').setInputFiles(files)
    await btn(b).waitFor()
    await click(a)
    await btn(b).click({ modifiers: ['Shift'] })
    await click('색상 프리셋')
    const file = page.getByLabel('색상 프리셋 파일', { exact: true })
    await file.setInputFiles({
      name: 'invalid.json',
      mimeType: 'application/json',
      buffer: Buffer.from(raw.replace(/"amount":72/, '"amount":172')),
    })
    await page.locator('.preset-work [role=alert]').waitFor()
    await file.setInputFiles(target)
    await frame()
    await click('다음 선택 컷')
    await page.getByText('2 / 2', { exact: true }).waitFor()
    await frame()
    const time = await page.locator('.preset-detail strong').first().textContent()
    const parts = time.split(' · ')[1].split(':').map(Number)
    const position = parts.reduce((n, v, i) => n * (i === 3 ? 30 : 60) + v, 0)
    await page.setViewportSize({ width: 390, height: 760 })
    assert.ok(await page.locator('dialog').evaluate((d) => d.scrollWidth <= d.clientWidth + 1))
    await page.setViewportSize({ width: 1440, height: 900 })
    const preview = await frame()
    await shot()
    await click('영상 2개에 적용')
    const next = await saved()
    assert.notEqual(next.id, first.id)
    assert.equal(next.looks.length, 1)
    for (const c of next.clips) {
      assert.equal(c.temperature, 38)
      assert.equal(c.exposure, 0.5)
      assert.equal(c.grade.amount, 72)
      assert.equal(c.grade.look, next.looks[0].id)
    }
    await jump(position)
    const applied = await read('.stage>canvas')
    await click('실행 취소')
    const restored = await saved()
    assert.ok(restored.clips.every((c) => !c.temperature && !c.grade))
    assert.equal(restored.colorPresets[0].name, name)
    await jump(position - 1)
    await jump(position)
    const before = await read('.stage>canvas')
    const error = diff(preview, applied),
      effect = diff(applied, before)
    assert.ok(error < 2 && effect > 5, JSON.stringify({ error, effect, position }))
    return { position, applied: next.clips.length, error, effect, name, undo: true }
  },
  files,
)
