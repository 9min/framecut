import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const folder = '.loop/evidence/' + (process.env.RUN || 'local')
mkdirSync(folder, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage()
  await page.goto('http://127.0.0.1:' + (process.env.FRAMECUT_RECHECK === '1' ? 5194 : 5180))
  await page.waitForSelector('.stage canvas[data-frame]')
  const results = await page.evaluate(async () => {
    const { frames } = await import('/src/media.ts')
    const { blank, clip, validate } = await import('/src/model.ts')
    const p = blank()
    p.tracks = { order: ['V3', 'V2', 'V1', 'A1'], names: {} }
    const count = 1800
    p.assets = Array.from({ length: 512 }, (_, i) => ({
      id: 'media' + i,
      name: '인터뷰 ' + i,
      width: 1920,
      height: 1080,
      frames: 720,
      kind: 'video',
      hasSound: true,
    }))
    const asset = (row, k) => p.assets[(row * 11 + k) % p.assets.length]
    const offset = (row, k) => row * 60 + (k % 5) * 75
    for (const [r, lane] of ['V1', 'V2', 'V3', 'T1', 'A1'].entries()) {
      for (let k = 0; k < count; k++) {
        const title = lane === 'T1'
        const c = {
          ...clip(title ? undefined : asset(r, k), k * 60, lane),
          id: lane + '-' + k,
          offset: title ? 0 : offset(r, k),
          len: 60,
        }
        if (r < 2 && k % 2 === 0) c.exit = { kind: 'dissolve', frames: 12, target: lane + '-' + (k + 1) }
        p.clips.push(c)
      }
    }
    p.clips.reverse()
    validate(p)
    // Isolate the real frame planner. Replace just the decoder with a timestamp
    // recorder. Do not label these times as end-to-end screen latency.
    let requests = [],
      closed = 0
    const bank = {
      async video(a) {
        return {
          origin: 0,
          video: {
            async *samplesAtTimestamps(times) {
              for (const t of times) {
                requests.push(a.id + '@' + Math.round(t * 30))
                yield { close: () => closed++ }
              }
            },
          },
        }
      },
    }
    let checked = 0
    async function seek(f) {
      const t = performance.now()
      for await (const picture of frames(p, bank, f, f + 1)) {
        picture.close()
      }
      const elapsed = performance.now() - t
      const k = Math.floor(f / 60)
      const required = []
      function add(r, i) {
        // A transition past either media boundary holds the edge frame.
        const source = asset(r, i)
        const wanted = Math.min(source.frames - 1, Math.max(0, offset(r, i) + f - 60 * i))
        required.push(source.id + '@' + wanted)
      }
      for (let r = 0; r < 3; r++) {
        add(r, k)
        if (r < 2 && f % 120 >= 54 && f % 120 < 66) add(r, k % 2 ? k - 1 : k + 1)
      }
      if (requests.sort().join() !== required.sort().join())
        throw Error(f + '프레임에서 다른 원본을 요청했습니다. ' + JSON.stringify({ requests, required }))
      checked += requests.length
      requests = []
      return elapsed
    }
    const first = await seek(0)
    for (const n of [53, 54, 59, 60, 65, 66, 43495, 107999]) await seek(n)
    const batches = [],
      batchSize = 12
    let total = 0
    for (let i = 0; i < 40; i++) {
      let batch = 0
      for (let j = 0; j < batchSize; j++) batch += await seek(((i * batchSize + j) * 4589 + 58) % 108000)
      total += batch
      batches.push(batch)
    }
    if (checked !== closed) throw Error('샘플 해제 누락')
    const sorted = batches.toSorted((a, b) => a - b)
    return {
      clips: p.clips.length,
      assets: p.assets.length,
      first,
      warmups: 9,
      checked,
      closed,
      seeks: batchSize * batches.length,
      batchSize,
      p50: sorted[19],
      p95: sorted[37],
      total,
      batches,
      decoder: 'timestamp recorder',
    }
  })
  assert.equal(results.seeks, 480)
  assert.equal(results.clips, 9000)
  assert.equal(results.checked, 1573)
  await page.evaluate(() => {
    const e = document.createElement('input')
    e.type = 'file'
    e.multiple = true
    e.id = 'seek-footage'
    document.body.append(e)
  })
  await page.locator('#seek-footage').setInputFiles(['.loop/media/A.mp4', '.loop/media/B.mp4'])
  results.real = await page.evaluate(async () => {
    const { frames, Bank } = await import('/src/media.ts')
    const { blank, clip, validate, edit } = await import('/src/model.ts')
    const p = blank()
    const bank = new Bank()
    const canvas = document.createElement('canvas')
    canvas.width = 960
    canvas.height = 540
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })
    for (const file of document.querySelector('#seek-footage').files) {
      const a = {
        id: file.name,
        name: file.name,
        width: 1920,
        height: 1080,
        frames: 300,
        kind: 'video',
        hasSound: true,
      }
      bank.files[a.id] = file
      p.assets.push(a)
    }
    for (let k = 0; k < 1800; k++) {
      const c = {
        ...clip(p.assets[k % 2], 60 * k),
        id: 'cut' + k,
        len: 60,
        offset: k === 725 ? 0 : (k % 4) * 24,
      }
      if (k % 2 === 0) c.exit = { kind: k % 4 ? 'wipe' : 'dissolve', frames: 12, target: 'cut' + (k + 1) }
      p.clips.push(c)
    }
    validate(p)
    const nest = edit(p, { type: 'nest', name: '한 시간', ids: p.clips.map((c) => c.id) })
    async function pixels(doc, f, n) {
      for await (const picture of frames(doc, bank, f, f + n)) {
        try {
          picture.draw(ctx)
        } finally {
          picture.close()
        }
        return new Uint32Array(ctx.getImageData(0, 0, 960, 540).data.buffer)
      }
      throw Error('그릴 화면이 없습니다.')
    }
    let checked = 0
    try {
      for (const f of [0, 53, 54, 59, 60, 65, 66, 177, 181, 43495, 43500, 43505, 107998]) {
        // A two-frame request walks the continuous playback path.
        const reference = await pixels(p, f, 2)
        if (reference[5000] === reference[0] && reference.every((x) => x === reference[0]))
          throw Error('빈 화면입니다.')
        for (const doc of [p, nest]) {
          const sample = await pixels(doc, f, 1)
          if (sample.some((v, k) => v !== reference[k]))
            throw Error(f + '프레임의 탐색 결과가 연속 재생과 다릅니다.')
          checked++
        }
      }
    } finally {
      bank.dispose()
    }
    return { checked, pixels: checked * 960 * 540, nested: true }
  })
  assert.equal(results.real.checked, 26)
  writeFileSync(folder + '/frame-index.json', JSON.stringify(results, null, 2))
  console.log(
    'PASS frame-index',
    results.checked,
    'samples ·',
    results.total,
    'ms · p95 per batch',
    results.p95,
  )
} finally {
  await browser.close()
}
