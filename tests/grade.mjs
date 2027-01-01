import assert from 'node:assert/strict'
import { createCanvas } from '@napi-rs/canvas'
import { execFileSync } from 'node:child_process'
import { project } from './edit-kit.mjs'
await project(
  'grade',
  async ({ page, click, key, input, jump, shot, render }) => {
    const pic = createCanvas(640, 360)
    const ctx = pic.getContext('2d')
    ctx.fillStyle = '#00ff00'
    ctx.fillRect(0, 0, 640, 360)
    ctx.fillStyle = '#2f71af'
    ctx.fillRect(0, 0, 400, 360)
    await page
      .locator('input[multiple]')
      .setInputFiles({ name: 'green.png', mimeType: 'image/png', buffer: pic.toBuffer('image/png') })
    await page.locator('.V1 .clip').nth(1).waitFor()
    await key('Delete')
    await key('Home')
    await click('green.png 미리보기')
    await click('V2에 겹쳐 놓기')
    await page.locator('.V2 .clip').waitFor()
    await page.locator('.grades summary').click()
    const load = async (content) =>
      page
        .getByLabel('LUT 파일')
        .setInputFiles({ name: 'Invert.cube', mimeType: 'text/plain', buffer: Buffer.from(content) })
    await load('LUT_3D_SIZE 4\n1 0 0')
    await page.locator('.grades .warning').waitFor()
    await load('LUT_3D_SIZE 2\n1 1 1\n0 1 1\n1 0 1\n0 0 1\n1 1 0\n0 1 0\n1 0 0\n0 0 0')
    await page.getByLabel('LUT 강도').waitFor()
    await page.getByLabel('크로마 키', { exact: true }).check()
    await page.getByLabel('마스크 모양').selectOption('ellipse')
    await input('왼쪽 자르기', 20)
    await jump(60)
    await shot()
    const color = (x, y) =>
      page
        .locator('.stage canvas')
        .evaluate(
          (c, [x, y]) =>
            Array.from(c.getContext('2d').getImageData(c.width * x, c.height * y, 1, 1).data).slice(0, 3),
          [x, y],
        )
    const middle = await color(0.5, 0.6),
      left = await color(0.1, 0.6),
      green = await color(0.8, 0.6),
      edge = await color(0.22, 0.22)
    for (const x of [left, green, edge])
      assert.ok(x[1] > 90 && x[0] < 35, JSON.stringify({ x, left, green, edge }))
    for (let i = 0; i < 3; i++)
      assert.ok(Math.abs(middle[i] - [208, 142, 80][i]) <= 3, JSON.stringify(middle))
    await key('Shift+g')
    await jump(61)
    const beforeLut = await color(0.5, 0.6)
    for (let i = 0; i < 3; i++)
      assert.ok(Math.abs(beforeLut[i] - [47, 113, 175][i]) <= 3, JSON.stringify(beforeLut))
    for (const [x, y] of [
      [0.1, 0.6],
      [0.8, 0.6],
      [0.22, 0.22],
    ]) {
      const kept = await color(x, y)
      assert.ok(kept[1] > 90 && kept[0] < 35, JSON.stringify({ x, y, kept }))
    }
    await key('Shift+g')
    await jump(60)
    assert.deepEqual(await color(0.5, 0.6), middle)
    await page.waitForSelector('.saved[title="저장됨"]')
    await page.reload()
    await page.waitForSelector('.V2 .clip')
    const { output } = await render()
    const raw = execFileSync('ffmpeg', [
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
    for (const [x, y, expected] of [
      [0.5, 0.6, middle],
      [0.1, 0.6, left],
      [0.8, 0.6, green],
      [0.22, 0.22, edge],
    ]) {
      const j = (Math.floor(y * 180) * 320 + Math.floor(x * 320)) * 3
      for (let k = 0; k < 3; k++)
        assert.ok(
          Math.abs(raw[j + k] - expected[k]) < 7,
          JSON.stringify({ x, y, expected, actual: raw.subarray(j, j + 3) }),
        )
    }
    return { middle, beforeLut, left, green, edge, reloaded: true }
  },
  ['A'],
)
