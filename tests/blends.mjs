import { project } from './edit-kit.mjs'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'

await project('blends', async ({ page, click, shot, render, jump }) => {
  const saved = () => page.locator('.saved[title="저장됨"]').waitFor()
  await saved()
  const samples = await page.evaluate(async () => {
    const { restore, save } = await import('/src/store.ts')
    const { blank, clip, edit } = await import('/src/model.ts')
    const { frames } = await import('/src/media.ts')
    const { blendModes } = await import('/src/blends.ts')
    const { project: p, revision } = await restore()
    const [a, b] = p.assets
    p.tracks = { order: ['V2', 'V1', 'A1'], names: {} }
    const left = { ...clip(b, 0, 'V2'), len: 15, offset: 10 }
    const right = { ...clip(b, 15, 'V2'), len: 15, offset: 40, blend: 'screen' }
    p.clips = [{ ...clip(a, 0), len: 30 }, left, right]
    const project = edit(p, { type: 'transition', kind: 'dissolve', frames: 12, id: left.id })
    await save({ project, revision: revision + 1, selection: left.id, head: 2 }, {})
    // Exact colors exercise blending over a nested layer and on the nested placement.
    let scene = blank()
    scene.tracks = p.tracks
    scene.assets = ['#40a0c0', '#c04080'].map((id) => ({
      kind: 'image',
      name: id,
      id,
      frames: 30,
      hasSound: false,
      width: 32,
      height: 32,
    }))
    const [under, over] = scene.assets
    const bank = {
      files: {},
      stills: {
        get: async (s) => ({
          displayWidth: 32,
          displayHeight: 32,
          close() {},
          draw(ctx, ...args) {
            ctx.fillStyle = s.id
            ctx.fillRect(...args)
          },
        }),
      },
    }
    const c = new OffscreenCanvas(32, 32),
      ctx = c.getContext('2d', { willReadFrequently: true })
    const pixel = async (project, n = 0) => {
      for await (const f of frames(project, bank, n, n + 1)) {
        f.draw(ctx)
        f.close()
        return [...ctx.getImageData(16, 16, 1, 1).data]
      }
    }
    const base = clip(under, 0),
      upper = clip(over, 0, 'V2')
    const sceneAt = (blend) => ({ ...scene, clips: [base, { ...upper, blend }] })
    const reference = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })
    const modes = []
    for (const blend of blendModes) {
      reference.globalCompositeOperation = 'source-over'
      reference.fillStyle = under.id
      reference.fillRect(0, 0, 1, 1)
      if (blend !== 'normal') reference.globalCompositeOperation = blend
      reference.fillStyle = over.id
      reference.fillRect(0, 0, 1, 1)
      const expected = [...reference.getImageData(0, 0, 1, 1).data]
      const actual = await pixel(sceneAt(blend))
      if (actual.some((x, i) => Math.abs(x - expected[i]) > 1))
        throw Error([blend, actual, expected].join(' '))
      modes.push(blend)
    }
    const group = edit(sceneAt('multiply'), { type: 'nest', ids: [upper.id] })
    const nested = await pixel(group)
    const layer = group.clips.find((x) => x.sequence)
    const combined = await pixel(edit(group, { type: 'change', id: layer.id, patch: { blend: 'screen' } }))
    const mix = edit({ ...scene, clips: [base] }, { type: 'adjustment', a: 0, b: 30 })
    const adjustment = await pixel(
      edit(mix, { type: 'change', id: mix.clips.at(-1).id, patch: { blend: 'screen', opacity: 50 } }),
    )
    const one = { ...upper, len: 15, opacity: 50, blend: 'multiply' }
    const two = { ...upper, id: 'other', start: 15, len: 15, opacity: 50, blend: 'screen' }
    const cross = edit(
      { ...scene, clips: [base, one, two] },
      { type: 'transition', id: one.id, kind: 'dissolve', frames: 12 },
    )
    const transparent = edit(cross, { type: 'nest', ids: [one.id, two.id] })
    const through = []
    for (const n of [1, 9, 12, 15, 20, 29]) through.push(await pixel(transparent, n))
    return { modes, nested, combined, adjustment, through }
  })
  const near = (got, expected, bound = 2) =>
    assert.ok(
      expected.every((v, i) => Math.abs(v - got[i]) <= bound),
      JSON.stringify({ got, expected }),
    )
  assert.equal(samples.modes.length, 16)
  near(samples.nested, [192, 64, 128, 255])
  near(samples.combined, [208, 184, 224, 255])
  near(samples.adjustment, [88, 190, 216, 255])
  for (const value of samples.through) near(value, [128, 112, 160, 255], 3)
  await page.reload()
  await page.waitForSelector('.stage canvas[data-frame]')
  const mode = page.getByLabel('혼합 모드', { exact: true })
  const read = async (n) => {
    await jump(n)
    return page
      .locator('.stage canvas')
      .evaluate((c) =>
        [...c.getContext('2d').getImageData(c.width * 0.28, c.height * 0.8, 1, 1).data].slice(0, 3),
      )
  }
  assert.equal(await mode.inputValue(), 'normal')
  const b = await read(1)
  await mode.selectOption('multiply')
  await saved()
  const dark = await read(2)
  await click('실행 취소')
  assert.equal(await mode.inputValue(), 'normal')
  near(await read(3), b)
  await click('다시 실행')
  assert.equal(await mode.inputValue(), 'multiply')
  const light = await read(27)
  assert.ok(dark[0] < 16 && dark[1] < 35 && dark[2] < 35, JSON.stringify(dark))
  assert.ok(light[0] > 130 && light[1] > 110 && light[2] > 110, JSON.stringify(light))
  await jump(12)
  await mode.scrollIntoViewIfNeeded()
  await shot()
  await saved()
  await page.reload()
  await page.waitForSelector('.stage canvas[data-frame]')
  assert.equal(await mode.inputValue(), 'multiply')
  const { output } = await render('-60', 60)
  const data = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', output, '-vf', 'scale=160:90:flags=area,format=rgb24', '-f', 'rawvideo', '-'],
    { maxBuffer: 4 * 1024 * 1024 },
  )
  assert.equal(data.length, 60 * 160 * 90 * 3)
  let worst = 0
  for (let f = 0; f < 60; f++) {
    const i = ((90 * f + 72) * 160 + 45) * 3
    const t = Math.min(1, Math.max(0, (f / 2 + 0.25 - 9) / 12))
    const expected = dark.map((v, i) => v * (1 - t) + light[i] * t)
    const got = [...data.subarray(i, i + 3)]
    near(got, expected, 7)
    worst = Math.max(worst, ...got.map((v, i) => Math.abs(v - expected[i])))
  }
  return {
    modes: samples.modes.length,
    nested: samples.nested,
    adjustment: samples.adjustment,
    through: samples.through[3],
    dark,
    light,
    worst,
    frames: 60,
  }
})
