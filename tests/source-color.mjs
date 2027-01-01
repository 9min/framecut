import { project } from './edit-kit.mjs'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
await project('source-color', async ({ page, click, jump, key, shot, render, folder }) => {
  const saved = () => page.locator('.saved[title="저장됨"]').waitFor()
  const projectState = async () => {
    await saved()
    return page.evaluate(async () => (await (await import('/src/store.ts')).restore()).project)
  }
  const close = () => click('닫기')
  await saved()
  await page.evaluate(async () => {
    const { restore, save } = await import('/src/store.ts')
    const { clip, edit } = await import('/src/model.ts')
    const { parseCube } = await import('/src/grade.ts')
    const { project: p, revision } = await restore()
    const [a, b] = p.assets
    const rows = ['LUT_3D_SIZE 2']
    for (let z = 0; z < 2; z++)
      for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) rows.push([z, y, x].join(' '))
    const look = parseCube('BGR.cube', rows.join('\n'))
    p.looks = [look]
    p.colorPresets = [
      {
        name: '바닷빛',
        values: {
          brightness: 80,
          contrast: 100,
          saturation: 100,
          temperature: 0,
          tint: 0,
          exposure: 0,
          highlights: 0,
          shadows: 0,
        },
        lut: { look: look.id, amount: 100 },
      },
    ]
    const first = { ...clip(a, 0), len: 60 }
    const tail = { ...clip(b, 60), len: 30, offset: 60, brightness: 50 }
    p.clips = [first, tail]
    const cut = edit(p, {
      type: 'multicam',
      id: first.id,
      angles: [
        { id: a.id, delta: 0 },
        { id: b.id, delta: 2 },
      ],
      cuts: [1, 2, 1, 2].map((camera, i) => ({ frame: i * 15, camera })),
    })
    const nested = edit(cut, { type: 'nest', ids: [tail.id], name: '엔딩' })
    await save({ project: nested, revision: revision + 1, selection: cut.clips[1].id, head: 19 }, {})
  })
  await page.reload()
  await page.waitForSelector('.stage canvas[data-frame="19"]')
  const clip = page.locator('.V1 .clip[data-start="15"]')
  const pixel = (selector) =>
    page
      .locator(selector)
      .evaluate((c) =>
        [...c.getContext('2d').getImageData(c.width * 0.28, c.height * 0.8, 1, 1).data].slice(0, 3),
      )
  const read = async (n) => {
    await jump(n)
    return pixel('.stage canvas')
  }
  const near = (got, expected, bound = 3) =>
    assert.ok(
      expected.every((v, i) => Math.abs(v - got[i]) <= bound),
      JSON.stringify({ got, expected }),
    )
  const base = await read(4)
  const raw = await read(20)
  const graded = raw.toReversed().map((n) => Math.round(n * 0.8))
  const nested = graded.map((n) => Math.round(n * 0.5))
  const select = async () => {
    await clip.click()
    await jump(19)
    await click('색상 프리셋')
    await click('원본 전체')
  }
  await select()
  await click('바닷빛 LUT')
  await page.getByText(/시퀀스 2개 · 이 원본을 쓴 3컷/).waitFor()
  await page.locator('.preset-image[aria-busy=false] canvas[aria-label="적용 후"]').waitFor()
  const preview = await pixel('.preset-image canvas')
  near(preview, graded)
  await shot()
  await page.setViewportSize({ width: 390, height: 740 })
  const fits = await page.locator('dialog').evaluate((d) => d.scrollWidth <= d.clientWidth + 1)
  assert.ok(fits)
  await page.getByRole('button', { name: '원본 전체에 적용' }).scrollIntoViewIfNeeded()
  await shot('-mobile')
  await page.setViewportSize({ width: 1440, height: 900 })
  await click('원본 전체에 적용')
  const after = await projectState()
  assert.equal(after.assets[1].sourceColor.name, '바닷빛')
  assert.equal(after.assets[0].sourceColor, undefined)
  assert.equal(after.clips.length, 5)
  assert.equal(await page.locator('.source-color-mark').count(), 1)
  near(await read(5), base)
  near(await read(19), graded)
  near(await read(53), graded)
  near(await read(70), nested)
  await key('Shift+g')
  near(await read(51), raw)
  near(await read(71), raw)
  await key('Shift+g')
  await click('실행 취소')
  near(await read(52), raw)
  await click('다시 실행')
  near(await read(53), graded)
  await clip.click()
  await click('멀티캠 편집')
  await page.getByLabel('멀티캠 위치').fill('19')
  await page.locator('.cam-grid canvas[data-frame="19"]').waitFor()
  const grid = await pixel('canvas[data-camera="2"]')
  near(grid, graded, 4)
  await shot('-grid')
  await key('Escape')
  await page.locator('dialog').waitFor({ state: 'hidden' })
  await select()
  await click('원본 보정 해제')
  await page.locator('.preset-image[aria-busy=false] canvas[aria-label="해제 후"]').waitFor()
  near(await pixel('.preset-image canvas'), raw)
  await click('원본 보정 해제 확인')
  near(await read(51), raw)
  await click('실행 취소')
  await select()
  await click('바닷빛 LUT')
  await click('프리셋 삭제')
  await click('삭제 확인')
  await close()
  const latest = await projectState()
  assert.equal(latest.colorPresets.length, 0)
  assert.equal(latest.assets[1].sourceColor.name, '바닷빛')
  const file = folder + '/source-color.framecut'
  await click('프로젝트 메뉴')
  const download = page.waitForEvent('download')
  await click('원본 포함 백업')
  await (await download).saveAs(file)
  const buffer = readFileSync(file)
  const meta = JSON.parse(buffer.subarray(13, 13 + buffer.readUInt32BE(9)).toString())
  assert.equal(meta.assets[1].sourceColor.lut.amount, 100)
  await page.getByTestId('archive').setInputFiles(file)
  await page.locator('output').filter({ hasText: '프로젝트를 열었습니다' }).waitFor()
  const restored = await projectState()
  assert.notEqual(latest.assets[1].id, restored.assets[1].id)
  assert.deepEqual(restored.assets[1].sourceColor, latest.assets[1].sourceColor)
  await page.reload()
  await page.waitForSelector('.stage canvas[data-frame]')
  near(await read(54), graded)
  near(await read(78), nested)
  const { output } = await render()
  const rgb = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', output, '-vf', 'scale=160:90:flags=area,format=rgb24', '-f', 'rawvideo', '-'],
    { maxBuffer: 8 * 1024 * 1024 },
  )
  assert.equal(rgb.length, 160 * 90 * 90 * 3)
  let worst = 0
  for (let i = 0; i < 90; i++) {
    const offset = ((i * 90 + 72) * 160 + 45) * 3
    const got = [...rgb.subarray(offset, offset + 3)]
    const want = i >= 60 ? nested : i % 30 < 15 ? base : graded
    near(got, want, 7)
    worst = Math.max(worst, ...got.map((n, j) => Math.abs(n - want[j])))
  }
  return { raw, base, preview, grid, nested, worst, frames: 90, archived: true }
})
