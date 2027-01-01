import { project } from './edit-kit.mjs'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
await project(
  'gradient-keys',
  async ({ page, key, click, btn, jump, input, shot, render }) => {
    await click('클립 A.mp4')
    await input('길이 초', 2)
    await jump(0)
    await key('Shift+l')
    await page.locator('.V2 .clip').waitFor()
    await click('흑백')
    const menu = page.getByLabel('그라데이션 마스크', { exact: true })
    const open = async () => {
      if (!(await menu.isVisible())) await page.locator('.grades summary').click()
      await page.locator('.gradient-control').evaluate((e) => e.scrollIntoView({ block: 'center' }))
    }
    await open()
    await menu.selectOption('linear')
    const change = (name, n) => input('그라데이션 ' + name, n)
    const read = async (name) =>
      Number(await page.getByLabel('그라데이션 ' + name, { exact: true }).inputValue())
    await change('시작 X', 10)
    await change('끝 X', 40)
    await change('시작 Y', 50)
    await change('끝 Y', 50)
    await click('그라데이션 키 추가')
    await jump(59)
    await change('시작 X', 60)
    await change('끝 X', 90)
    await click('이전 그라데이션 키')
    assert.equal(await read('시작 X'), 10)
    await click('다음 그라데이션 키')
    assert.equal(await read('시작 X'), 60)
    await click('그라데이션 키 삭제')
    assert.equal(await read('시작 X'), 10)
    await click('실행 취소')
    assert.equal(await read('끝 X'), 90)
    const at = (n) => 92 * Math.min(1, Math.max(0, (0.5 - (0.1 + (0.5 * n) / 59)) / 0.3))
    const samples = []
    for (const n of [0, 15, 25, 30, 40, 55, 59]) {
      await jump(n)
      const actual = await page.locator('.stage canvas').evaluate((c) => {
        const [r, g] = c.getContext('2d').getImageData(c.width / 2, c.height * 0.72, 1, 1).data
        return g - r
      })
      samples.push(actual)
      assert.ok(Math.abs(actual - at(n)) < 4, JSON.stringify({ n, actual, expected: at(n) }))
    }
    await jump(30)
    assert.ok(Math.abs((await read('시작 X')) - 35.42) < 0.01)
    await open()
    await shot()
    await jump(28)
    await key('s')
    await page.locator('.V2 .clip[data-start="28"]').waitFor()
    await key('Control+a')
    await btn('시퀀스 중첩').waitFor()
    await click('시퀀스 중첩')
    await click('중첩 만들기')
    await page.locator('[data-sequence]').waitFor()
    await page.locator('.saved[title="저장됨"]').waitFor()
    await page.reload()
    await page.locator('[data-sequence]').waitFor()
    const { output, codes } = await render('', 60)
    assert.equal(codes.length, 120)
    const decoded = execFileSync('ffmpeg', [
      '-v',
      'error',
      '-i',
      output,
      '-vf',
      'crop=8:8:iw/2-4:ih*0.72-4,format=rgb24',
      '-f',
      'rawvideo',
      '-',
    ])
    assert.equal(decoded.length, 120 * 8 * 8 * 3)
    let worst = 0
    for (let k = 0; k < 120; k++) {
      const i = (k * 64 + 36) * 3
      const error = Math.abs(decoded[i + 1] - decoded[i] - at(k / 2))
      worst = Math.max(worst, error)
      assert.ok(
        error <= 7,
        JSON.stringify({ k, expected: at(k / 2), actual: decoded[i + 1] - decoded[i], error }),
      )
    }
    return { preview: samples, frames: 120, worst }
  },
  ['A'],
)
