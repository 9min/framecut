import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'
await project('transition', async ({ page, click, key, input, jump, total, shot, render }) => {
  await total(20)
  await click('클립 A.mp4')
  await key('d')
  await page.getByLabel('크로스 디졸브 18프레임').waitFor()
  await page.locator('.transition-ui summary').click()
  await input('전환 길이', 20)
  await page.getByText(/총 20프레임 반복/).waitFor()
  const kind = page.getByLabel('전환 종류')
  const set = async (k) => {
    await kind.selectOption(k)
    await click('전환 적용')
  }
  const pixel = async (x, y) =>
    page
      .locator('.stage canvas')
      .evaluate(
        (c, [x, y]) => [...c.getContext('2d').getImageData(x * c.width, y * c.height, 1, 1).data].slice(0, 3),
        [x, y],
      )
  await set('white')
  await jump(300)
  assert.ok((await pixel(0.4, 0.7)).every((v) => v > 230))
  await set('black')
  await jump(299)
  assert.ok((await pixel(0.4, 0.7)).every((v) => v < 22))
  await set('wipe')
  await jump(300)
  const l = await pixel(0.1, 0.7),
    r = await pixel(0.8, 0.7)
  assert.ok(l[0] > l[1] && r[1] > r[0], JSON.stringify({ l, r }))
  await set('wipeRight')
  await jump(299)
  assert.ok((await pixel(0.1, 0.7))[1] > 80)
  await set('dissolve')
  await jump(300)
  const preview = await pixel(132 / 240, 10 / 135)
  assert.ok(
    preview.every((v) => Math.abs(v - 134) < 15),
    JSON.stringify(preview),
  )
  await shot()
  await jump(90)
  await key('i')
  await jump(150)
  await key('o')
  await click('리플 삭제 (Shift+Delete)')
  await total(18)
  await page.locator('.V1 .clip').first().click()
  if (!(await page.locator('.transition-ui[open]').count()))
    await page.locator('.transition-ui summary').click()
  await input('전환 길이', 20)
  await set('dissolve')
  await page.getByText(/컷 앞뒤로/).waitFor()
  await page.waitForSelector('.saved[title="저장됨"]')
  await page.reload()
  await total(18)
  const { codes, at } = await render()
  assert.equal(codes.length, 540)
  const base = (f) => (f < 90 ? f : f < 240 ? f + 60 : 512 + f - 240)
  const black = at(0, 132, 10),
    white = at(270, 132, 10)
  let peak = 0
  for (let f = 0; f < 540; f++) {
    const n = f >= 80 && f < 100 ? 90 : f >= 230 && f < 250 ? 240 : 0
    if (!n) {
      assert.equal(codes[f], base(f), 'Frame ' + f)
      continue
    }
    const a = n === 90 ? f : Math.min(f + 60, 299),
      b = n === 90 ? f + 60 : 512 + Math.max(0, f - 240)
    const t = (f - n + 10.5) / 20
    for (let j = 0; j < 10; j++) {
      const x = 10 + Math.round(j * 13.5),
        v = at(f, x, 10)
      const expected = (a & (1 << j) ? white : black) * (1 - t) + (b & (1 << j) ? white : black) * t
      peak = Math.max(peak, Math.abs(v - expected))
      assert.ok(Math.abs(v - expected) < 12, JSON.stringify({ f, j, v, expected, black, white }))
    }
  }
  return { frames: codes.length, crossfadeBits: 400, maxError: peak, preview }
})
