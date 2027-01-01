import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'
import { execFileSync } from 'node:child_process'
await project('nested-transition', async ({ page, click, key, input, jump, shot, render }) => {
  // Hidden green layers must not leak through a dissolve on the groups.
  const composite = await page.evaluate(async () => {
    const { blank, clip, edit } = await import('/src/model.ts')
    const { frames } = await import('/src/media.ts')
    let p = blank()
    p.tracks = { order: ['V2', 'V1', 'A1'], names: {} }
    p.assets = ['#00ff00', '#ff0000', '#0000ff'].map((id) => ({
      id,
      name: id,
      kind: 'image',
      frames: 20,
      hasSound: false,
      width: 16,
      height: 16,
    }))
    const [under, red, blue] = p.assets
    const groups = [
      [clip(under, 0), clip(red, 0, 'V2')],
      [clip(under, 20), clip(blue, 20, 'V2')],
    ]
    p.clips = groups.flat()
    for (const group of groups) p = edit(p, { type: 'nest', ids: group.map((c) => c.id) })
    p = edit(p, { type: 'transition', id: p.clips[0].id, kind: 'dissolve', frames: 20 })
    let opened = 0,
      closed = 0
    const bank = {
      files: {},
      stills: {
        get: async (a) => {
          opened++
          return {
            displayWidth: 16,
            displayHeight: 16,
            draw(ctx, ...args) {
              ctx.fillStyle = a.id
              ctx.fillRect(...args)
            },
            close() {
              closed++
            },
          }
        },
      },
    }
    const ctx = new OffscreenCanvas(16, 16).getContext('2d')
    const pixels = []
    for await (const f of frames(p, bank, 10, 30)) {
      f.draw(ctx)
      pixels.push([...ctx.getImageData(8, 8, 1, 1).data])
      f.close()
    }
    return { pixels, opened, closed }
  })
  assert.equal(composite.opened, 44)
  assert.equal(composite.closed, 44)
  for (const [i, [r, g, b, a]] of composite.pixels.entries()) {
    const t = (i + 0.5) / 20
    assert.ok(
      !g && Math.abs(255 * (1 - t) - r) <= 2 && Math.abs(255 * t - b) <= 2 && a >= 253,
      JSON.stringify({ i, r, g, b, a }),
    )
  }
  await click('클립 A.mp4')
  await input('길이 초', 2)
  await click('클립 B.mp4')
  await input('시작 초', 2)
  await input('길이 초', 2)
  for (const [asset, name] of [
    ['A', '오프닝'],
    ['B', '인터뷰'],
  ]) {
    await click('클립 ' + asset + '.mp4')
    await key('Shift+n')
    await page.getByLabel('시퀀스 이름').fill(name)
    await click('중첩 만들기')
  }
  const first = page.locator('.clip[data-sequence][data-start="0"]')
  assert.equal(await page.locator('.V1 .clip[data-sequence]').count(), 2)
  const before = await render('-before')
  await first.click()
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
  const pixel = (x, y) =>
    page
      .locator('.stage canvas')
      .evaluate(
        (c, [x, y]) => [...c.getContext('2d').getImageData(x * c.width, y * c.height, 1, 1).data].slice(0, 3),
        [x, y],
      )
  await set('white')
  await jump(60)
  assert.ok((await pixel(0.4, 0.7)).every((v) => v > 230))
  await set('black')
  await jump(59)
  assert.ok((await pixel(0.4, 0.7)).every((v) => v < 22))
  await set('wipe')
  await jump(60)
  const l = await pixel(0.1, 0.7),
    r = await pixel(0.8, 0.7)
  assert.ok(l[0] > l[1] && r[1] > r[0], JSON.stringify([l, r]))
  await set('wipeRight')
  await jump(59)
  assert.ok((await pixel(0.1, 0.7))[1] > 80)
  await set('dissolve')
  await jump(60)
  await shot()
  await click('실행 취소')
  await click('다시 실행')
  await page.locator('.saved[title="저장됨"]').waitFor()
  await page.reload()
  await page.getByLabel('크로스 디졸브 20프레임').waitFor()
  const audio = (file) =>
    execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '2', '-ar', '48000', '-f', 'f32le', 'pipe:1'], {
      maxBuffer: 2400000,
    })
  const errors = []
  for (const rate of [30, 60]) {
    const factor = rate / 30
    const { codes, at, output } = await render('-' + rate, rate)
    assert.equal(codes.length, 120 * factor)
    assert.ok(audio(before.output).equals(audio(output)))
    const black = at(0, 132, 10),
      white = at(98 * factor, 132, 10)
    let peak = 0
    for (let k = 0; k < codes.length; k++) {
      const f = k / factor,
        n = Math.floor(f)
      if (f < 50 || f >= 70) {
        assert.equal(codes[k], n < 60 ? n : n - 60 + 512)
        continue
      }
      const left = Math.min(59, n),
        right = 512 + Math.max(0, n - 60)
      const t = (f - 50 + 0.5 / factor) / 20
      for (let j = 0; j < 10; j++) {
        const v = at(k, 10 + Math.round(j * 13.5), 10)
        const expected = (left & (1 << j) ? white : black) * (1 - t) + (right & (1 << j) ? white : black) * t
        peak = Math.max(peak, Math.abs(v - expected))
        assert.ok(Math.abs(v - expected) < 12, JSON.stringify({ rate, f, j, v, expected }))
      }
    }
    errors.push(+peak.toFixed(2))
  }
  return { layerSamples: composite.closed, frames: 360, blendedBits: 600, errors, audioIdentical: true }
})
