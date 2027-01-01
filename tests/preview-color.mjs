import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { project } from './edit-kit.mjs'

await project(
  'preview-color',
  async ({ page, click, key, jump, shot, btn, render, total }) => {
    await total(10)
    await jump(0)
    await key('Shift+l')
    await click('흑백')
    const pixel = (selector = '.stage>canvas') =>
      page
        .locator(selector)
        .evaluate((c) =>
          [...c.getContext('2d').getImageData(c.width * 0.35, c.height * 0.68, 1, 1).data].slice(0, 3),
        )
    const gray = (rgb) => Math.min(...rgb) > 50 && Math.max(...rgb) - Math.min(...rgb) < 5
    await jump(62)
    const graded = await pixel()
    assert.ok(gray(graded), JSON.stringify(graded))
    await key('Shift+b')
    await page.locator('.reference-still canvas').waitFor()
    await click('재생 상태')
    await click('미리보기 색 보정 끄기 · Shift+G')
    const restore = btn('미리보기 색 보정 다시 켜기')
    await restore.waitFor()
    await jump(63)
    const raw = await pixel()
    assert.ok(raw[0] < 30 && raw[1] > 90 && raw[2] > 105, JSON.stringify(raw))
    assert.deepEqual(await pixel('.reference-still canvas'), graded)
    await shot()
    await key('Escape')
    await restore.click()
    await jump(64)
    assert.ok(gray(await pixel()))
    await key('Control+a')
    await click('시퀀스 중첩')
    await click('중첩 만들기')
    const nested = page.locator('.clip[data-sequence]')
    await nested.waitFor()
    await jump(60)
    assert.ok(gray(await pixel()))
    await click('재생')
    await btn('일시 정지').waitFor()
    await key('Shift+g')
    await restore.waitFor()
    await btn('재생').waitFor()
    await jump(63)
    assert.deepEqual(await pixel(), raw)
    await page.locator('.saved[title="저장됨"]').waitFor()
    const { output, codes } = await render()
    assert.equal(codes.length, 300)
    const data = execFileSync('ffmpeg', [
      '-v',
      'error',
      '-ss',
      '2',
      '-i',
      output,
      '-frames:v',
      '1',
      '-vf',
      'scale=320:180:flags=area,format=rgb24',
      '-f',
      'rawvideo',
      'pipe:1',
    ])
    const offset = (Math.floor(0.68 * 180) * 320 + Math.floor(0.35 * 320)) * 3
    const encoded = [...data.subarray(offset, offset + 3)]
    assert.ok(
      gray(encoded) && encoded.every((x, i) => Math.abs(x - graded[i]) < 7),
      JSON.stringify({ graded, encoded }),
    )
    await restore.waitFor()
    await page.reload()
    await nested.waitFor()
    await jump(64)
    assert.ok(gray(await pixel()))
    assert.equal(await restore.count(), 0)
    return { graded, raw, encoded, frames: codes.length }
  },
  ['A'],
)
