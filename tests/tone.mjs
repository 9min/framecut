import assert from 'node:assert/strict'
import { createCanvas } from '@napi-rs/canvas'
import { mkdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { project } from './edit-kit.mjs'

const folder = '.loop/evidence/' + (process.env.RUN || 'local')
mkdirSync(folder, { recursive: true })
const file = folder + '/steps.png'
const image = createCanvas(640, 360)
const ctx = image.getContext('2d')
for (const [i, gray] of [32, 104, 156, 206].entries()) {
  ctx.fillStyle = 'rgb(' + [gray, gray, gray].join(',') + ')'
  ctx.fillRect(i * 160, 0, 160, 360)
}
writeFileSync(file, image.toBuffer('image/png'))
await project(
  'tone',
  async ({ page, click, key, jump, input, total, shot, render }) => {
    await total(5)
    const ramp = async (f) => {
      await jump(f)
      return page
        .locator('.stage>canvas')
        .evaluate((c) =>
          [0.125, 0.375, 0.625, 0.875].map((x) =>
            [...c.getContext('2d').getImageData(x * c.width, c.height * 0.5, 1, 1).data].slice(0, 3),
          ),
        )
    }
    const panel = page.locator('.tone summary')
    const base = await ramp(1)
    assert.deepEqual(
      base,
      [32, 104, 156, 206].map((x) => [x, x, x]),
    )
    await panel.click()
    await input('어두운 영역 값', 75)
    await input('밝은 영역 값', -60)
    const levels = await ramp(2)
    assert.ok(levels[0][0] > base[0][0] + 6 && levels[3][0] < base[3][0] - 15, JSON.stringify(levels))
    await input('색온도 값', 50)
    await input('색조 값', 12)
    await input('노출 값', 0.4)
    const warm = await ramp(3)
    assert.ok(warm[1][0] > warm[1][2] + 27)
    await click('색온도와 노출 초기화')
    assert.deepEqual(await ramp(4), base)
    await click('실행 취소')
    assert.deepEqual(await ramp(5), warm)
    await click('색온도와 노출 초기화')
    await jump(0)
    await key('Shift+l')
    await page.locator('.clip[data-adjustment=true]').waitFor()
    await panel.click()
    await input('색온도 값', -45)
    await input('색조 값', -20)
    await input('노출 값', -0.3)
    const cool = await ramp(6)
    assert.ok(cool[1][2] > cool[1][0] + 20)
    await shot()
    await key('Control+a')
    await click('시퀀스 중첩')
    await click('중첩 만들기')
    const nested = page.locator('.clip[data-sequence]')
    await nested.waitFor()
    assert.deepEqual(await ramp(7), cool)
    await panel.click()
    await input('노출 값', 0.8)
    const final = await ramp(8)
    assert.ok(final[1][0] > cool[1][0] + 12)
    await key('Shift+g')
    assert.deepEqual(await ramp(9), base)
    await page.locator('.saved[title="저장됨"]').waitFor()
    await page.reload()
    await nested.waitFor()
    assert.deepEqual(await ramp(10), final)
    const { output, codes } = await render()
    assert.equal(codes.length, 150)
    const bytes = execFileSync('ffmpeg', [
      '-v',
      'error',
      '-i',
      output,
      '-vf',
      'scale=4:1:flags=area,format=rgb24',
      '-f',
      'rawvideo',
      'pipe:1',
    ])
    assert.equal(bytes.length, 150 * 12)
    const expect = final.flat()
    const maxError = bytes.reduce((m, v, i) => Math.max(m, Math.abs(v - expect[i % 12])), 0)
    assert.ok(maxError <= 7, JSON.stringify({ final, frame: [...bytes.subarray(0, 12)], maxError }))
    return { levels, warm, cool, final, maxError, frames: codes.length }
  },
  [file],
)
