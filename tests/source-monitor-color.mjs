import { project } from './edit-kit.mjs'
import assert from 'node:assert/strict'
await project(
  'source-monitor-color',
  async ({ page, click, btn, shot, key, input, jump }) => {
    const other = 'B.mp4 미리보기'
    const open = async (file) => {
      await click('가져오기 옵션')
      const choose = page.waitForEvent('filechooser')
      await click('미디어에만 가져오기')
      await (await choose).setFiles(file)
    }
    const clear = () => page.locator('dialog[aria-label="원본 색 보정"]').waitFor({ state: 'hidden' })
    const read = async (label) => {
      const c = page.locator('.preset-image[aria-busy=false] canvas[aria-label="' + label + '"]')
      await c.waitFor()
      return c.evaluate((c) =>
        [...c.getContext('2d').getImageData(0.28 * c.width, 0.8 * c.height, 1, 1).data].slice(0, 3),
      )
    }
    const near = (got, expected) =>
      assert.ok(
        expected.every((v, i) => Math.abs(v - got[i]) <= 3),
        JSON.stringify({ got, expected }),
      )
    await jump(130)
    await open('.loop/media/B.mp4')
    await click(other)
    await input('원본 시작 프레임', 45)
    await input('원본 끝 프레임', 120)
    await page.waitForFunction(() => {
      const v = document.querySelector('dialog video')
      return v.readyState >= 2 && !v.seeking && Math.floor(v.currentTime * 30 + 0.001) === 119
    })
    const state = () =>
      page.evaluate(() => ({
        url: document.querySelector('dialog video').currentSrc,
        range: ['원본 시작 프레임', '원본 끝 프레임', '원본 탐색'].map(
          (name) => document.querySelector('[aria-label="' + name + '"]').value,
        ),
        position: document.querySelector('.stage canvas').dataset.frame,
        clips: document.querySelectorAll('.V1 .clip').length,
      }))
    const before = await state()
    assert.deepEqual(before.range, ['45', '120', '119'])
    await click('원본 색 보정')
    await page.getByText('원본 · 00:00:03:29', { exact: true }).waitFor()
    const original = await read('현재 보정')
    const preset = {
      format: 'framecut-color',
      version: 1,
      name: '어둡게',
      values: {
        brightness: 50,
        saturation: 100,
        contrast: 100,
        temperature: 0,
        tint: 0,
        exposure: 0,
        highlights: 0,
        shadows: 0,
      },
    }
    await page
      .getByLabel('색상 프리셋 파일')
      .setInputFiles({
        name: 'dark.framecut-color.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(preset)),
      })
    const after = await read('적용 후')
    near(
      after,
      original.map((v) => v * 0.5),
    )
    await click('보정 전')
    near(await read('보정 전'), original)
    assert.ok(await btn('원본 전체에 적용').isDisabled())
    await click('보정 후')
    const slider = page.getByLabel('원본 보정 위치')
    await slider.focus()
    await slider.press('ArrowLeft')
    assert.equal(await slider.inputValue(), '118')
    await key('i')
    await key('o')
    await key('Comma')
    await key('Period')
    await read('적용 후')
    await shot()
    await click('원본 전체에 적용')
    await clear()
    await page.getByText('소스 모니터 · 보정 전', { exact: true }).waitFor()
    assert.deepEqual(await state(), before)
    await click('원본 색 보정')
    await click('원본 보정 해제')
    near(await read('해제 후'), original)
    await key('Escape')
    await clear()
    assert.deepEqual(await state(), before)
    await click('트랙 끝에 추가')
    await page.locator('.V1 .clip[data-start="300"]').waitFor()
    await jump(310)
    const stage = await page
      .locator('.stage canvas')
      .evaluate((c) =>
        [...c.getContext('2d').getImageData(0.28 * c.width, 0.8 * c.height, 1, 1).data].slice(0, 3),
      )
    near(stage, after)
    await page.locator('.saved[title="저장됨"]').waitFor()
    await page.reload()
    await click(other)
    await click('원본 색 보정')
    near(await read('현재 보정'), after)
    await click('원본 보정 해제')
    await click('원본 보정 해제 확인')
    await clear()
    await click('닫기')
    await jump(320)
    near(
      await page
        .locator('.stage canvas')
        .evaluate((c) =>
          [...c.getContext('2d').getImageData(0.28 * c.width, 0.8 * c.height, 1, 1).data].slice(0, 3),
        ),
      original,
    )
    await open('public/demo/15708456.jpg')
    await click('15708456.jpg 미리보기')
    await click('원본 색 보정')
    assert.equal(await slider.count(), 0)
    await click('어둡게')
    await read('적용 후')
    await click('원본 전체에 적용')
    await clear()
    await click('닫기')
    assert.equal(await page.locator('.source-color-mark').count(), 1)
    return { original, after, stage, marks: before.range, assetUses: 0, still: true }
  },
  ['A'],
)
