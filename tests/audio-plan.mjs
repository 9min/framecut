import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
const folder = '.loop/evidence/' + (process.env.RUN || 'local')
mkdirSync(folder, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage()
  await page.goto('http://127.0.0.1:5180')
  await page.waitForSelector('canvas[data-frame]')
  const summary = await page.evaluate(async () => {
    const { clip, blank, stop } = await import('/src/model.ts')
    const { activeBus, channelGains } = await import('/src/mixer.ts')
    const { audioPlan } = await import('/src/audio-plan.ts')
    const p = { ...blank(), mixer: { master: { gain: -3, balance: 0, mute: false, solo: false } } }
    const end = 30 * 60 * 30
    p.assets = Array.from({ length: 512 }, (_, i) => ({
      id: String(i),
      kind: 'audio',
      hasSound: true,
      frames: 110,
    }))
    p.tracks = { order: ['V1', ...Array.from({ length: 8 }, (_, i) => 'A' + (i + 1))], names: {} }
    // Interleave out-of-order cuts. All 8 buses overlap at any instant.
    p.clips = Array.from({ length: 4096 }, (_, i) => {
      const rank = (i * 2311) % 4096,
        j = rank % 512
      const start = Math.floor((j * end) / 512),
        lane = 'A' + (1 + Math.floor(rank / 512))
      return {
        ...clip(p.assets[j], start, lane),
        len: Math.floor(((j + 1) * end) / 512) - start,
        gain: (i % 16) - 8,
        rank: i,
      }
    })
    function measure(indexed) {
      const start = performance.now()
      const entries = [],
        levels = []
      function push(c, gain) {
        entries.push(c.rank)
        levels.push(gain[0], gain[1])
      }
      if (indexed) {
        const plan = audioPlan(p, 0, end)
        for (let f = 0; f < end; f += 6) {
          for (const e of plan.block(f, f + 6)) push(e.clip, e.gain)
          entries.push(-1)
        }
      } else {
        const all = p.clips.filter(
          (c) =>
            !c.disabled &&
            c.clock?.from !== 0 &&
            !c.muted &&
            activeBus(p, c) &&
            !p.muted[c.lane] &&
            p.assets.some((a) => a.id === c.asset && a.hasSound),
        )
        for (let f = 0; f < end; f += 6) {
          for (const c of all) if (c.start < f + 6 && stop(c) > f) push(c, channelGains(p, c))
          entries.push(-1)
        }
      }
      return { entries, levels, ms: performance.now() - start }
    }
    const base = measure(false)
    const runs = []
    for (let i = 0; i < 7; i++) {
      const a = measure(i % 2 === 0),
        b = measure(i % 2 !== 0)
      for (const actual of [a, b]) {
        for (const key of ['entries', 'levels']) {
          if (actual[key].length !== base[key].length || actual[key].some((v, j) => v !== base[key][j]))
            throw Error('differing ' + key)
        }
      }
      runs.push(i % 2 === 0 ? [b.ms, a.ms] : [a.ms, b.ms])
    }
    const median = (i) => runs.map((r) => r[i]).sort((a, b) => a - b)[3]
    return {
      tracks: 8,
      clips: p.clips.length,
      assets: p.assets.length,
      blocks: end / 6,
      hits: base.levels.length / 2,
      runs,
      before: median(0),
      after: median(1),
    }
  })
  assert.equal(summary.blocks, 9000)
  assert.ok(summary.hits >= 72000)
  writeFileSync(folder + '/audio-plan.json', JSON.stringify(summary, null, 2))
  console.log('PASS audio scheduling', summary)
} finally {
  await browser.close()
}
