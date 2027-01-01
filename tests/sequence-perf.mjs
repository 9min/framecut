import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'
await project(
  'sequence-perf',
  async ({ page }) => {
    await page.evaluate(() => {
      const i = document.createElement('input')
      i.type = 'file'
      i.id = 'sequence-source'
      document.body.append(i)
    })
    await page.locator('#sequence-source').setInputFiles('.loop/media/A.mp4')
    const data = await page.evaluate(async () => {
      const { frames, Bank } = await import('/src/media.ts')
      const { blank, clip, edit } = await import('/src/model.ts')
      const p = blank()
      const bank = new Bank()
      const file = document.querySelector('#sequence-source').files[0]
      const asset = {
        id: 'source',
        kind: 'video',
        frames: 300,
        name: 'A',
        hasSound: true,
        width: 1920,
        height: 1080,
      }
      p.assets = [asset]
      p.clips = [clip(asset, 0)]
      bank.files[asset.id] = file
      let nested = p
      for (let i = 0; i < 3; i++) nested = edit(nested, { type: 'nest', ids: [nested.clips[0].id] })
      // An empty grade takes the isolated compositing path with unchanged pixels.
      // Compare it in the same tab, with the same media and decoder cache.
      const isolate = (c) => (c.sequence ? { ...c, grade: {} } : c)
      const buffered = {
        ...nested,
        clips: nested.clips.map(isolate),
        sequences: nested.sequences.map((s) => ({ ...s, clips: s.clips.map(isolate) })),
      }
      const Native = window.OffscreenCanvas
      let count = 0
      window.OffscreenCanvas = class extends Native {
        constructor(w, h) {
          super(w, h)
          if (w === 1920 && h === 1080) count++
        }
      }
      const stage = new Native(1920, 1080)
      const ctx = stage.getContext('2d', { alpha: false, willReadFrequently: true })
      const trial = async (q, n) => {
        count = 0
        const before = performance.now()
        let good = 0
        for await (const frame of frames(q, bank, 0, n)) {
          try {
            frame.draw(ctx)
            const strip = ctx.getImageData(0, 44, 1180, 1).data
            let code = 0
            for (let k = 0; k < 10; k++) if (strip[(40 + 108 * k) * 4] > 128) code += 2 ** k
            if (code === frame.index) good++
          } finally {
            frame.close()
          }
        }
        return { ms: performance.now() - before, buffers: count, good }
      }
      try {
        const warmup = [await trial(nested, 12), await trial(buffered, 12)]
        const trials = []
        for (const kind of [
          'flat',
          'nested',
          'buffered',
          'buffered',
          'nested',
          'flat',
          'flat',
          'buffered',
          'nested',
          'nested',
          'buffered',
          'buffered',
          'nested',
          'nested',
          'buffered',
        ]) {
          trials.push({
            kind,
            ...(await trial(kind === 'flat' ? p : kind === 'buffered' ? buffered : nested, 90)),
          })
        }
        const median = (kind) => {
          const sorted = trials
            .filter((t) => t.kind === kind)
            .map((t) => t.ms)
            .sort((a, b) => a - b)
          return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2
        }
        return {
          warmup,
          trials,
          flat: median('flat'),
          nested: median('nested'),
          buffered: median('buffered'),
        }
      } finally {
        window.OffscreenCanvas = Native
        bank.dispose()
      }
    })
    for (const r of data.trials) {
      assert.equal(r.good, 90)
      assert.equal(r.buffers, r.kind === 'buffered' ? 3 : 0)
    }
    return data
  },
  ['A'],
)
