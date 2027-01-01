import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const folder = '.loop/evidence/' + (process.env.RUN || 'local')
mkdirSync(folder, { recursive: true })
const b = await chromium.launch({ channel: 'chrome' })
try {
  const page = await b.newPage()
  await page.goto('http://127.0.0.1:' + (process.env.FRAMECUT_RECHECK === '1' ? 5194 : 5180))
  await page.waitForSelector('.stage canvas[data-frame]')
  await page.evaluate(() => {
    const e = document.createElement('input')
    e.type = 'file'
    e.id = 'tiles'
    e.multiple = true
    document.body.appendChild(e)
  })
  await page.locator('#tiles').setInputFiles(['.loop/media/A.mp4', '.loop/media/B.mp4'])
  const result = await page.evaluate(async () => {
    const { frames, Bank } = await import('/src/media.ts')
    const { clip, blank, validate } = await import('/src/model.ts')
    const bank = new Bank(),
      p = blank()
    const canvas = document.createElement('canvas')
    canvas.width = 1920
    canvas.height = 1080
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })
    const originals = Array.from(document.querySelector('#tiles').files)
    const offsets = [0, 17, 30, 49]
    p.tracks = { order: ['V4', 'V3', 'V2', 'V1', 'A1'], names: {} }
    p.clips = offsets.map((offset, i) => {
      const file = originals[i % 2]
      const a = {
        id: 'source' + i,
        kind: 'video',
        frames: 300,
        width: 1920,
        height: 1080,
        hasSound: true,
        name: file.name,
      }
      p.assets.push(a)
      bank.files[a.id] = file
      return {
        ...clip(a, 0, 'V' + (i + 1)),
        len: 240,
        offset,
        x: i % 2 ? 25 : -25,
        y: i < 2 ? -25 : 25,
        scale: 50,
      }
    })
    validate(p)
    const times = [],
      failures = []
    async function seek(f, record) {
      const begin = performance.now()
      for await (const picture of frames(p, bank, f, f + 1)) {
        try {
          picture.draw(ctx)
        } finally {
          picture.close()
        }
      }
      const elapsed = performance.now() - begin
      if (record) times.push(elapsed)
      for (let k = 0; k < 4; k++) {
        const x = (k % 2) * 960,
          y = k < 2 ? 0 : 540
        const bits = ctx.getImageData(x, y + 40, 600, 1).data
        let code = 0
        for (let j = 0; j < 10; j++) if (bits[(40 + 54 * j) * 4] > 128) code += 1 << j
        const expected = f + offsets[k] + (k % 2) * 512
        if (code !== expected) failures.push({ layer: k, code, expected })
      }
    }
    try {
      for (const f of [0, 70, 158]) await seek(f, false)
      for (let i = 0; i < 30; i++) await seek((i * 73 + 37) % 240, true)
    } finally {
      bank.dispose()
    }
    const sorted = [...times].sort((a, b) => a - b)
    return {
      layers: 4,
      width: canvas.width,
      seeks: times.length,
      p50: sorted[14],
      p95: sorted[28],
      max: sorted.at(-1),
      times,
      failures,
    }
  })
  writeFileSync(folder + '/layers.json', JSON.stringify(result, null, 2))
  assert.deepEqual(result.failures.slice(0, 3), [])
  console.log('PASS · 4x1080p · 30 seeks, 132 layer codes', result.p50, result.p95, result.max)
} finally {
  await b.close()
}
