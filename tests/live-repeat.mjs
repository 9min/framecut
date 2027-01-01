import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { tapPlayback } from './audio-tap.mjs'
import { project } from './edit-kit.mjs'

// A frame counter over a continuous tone at exactly 30 periods per frame.
// Restarting the output bus creates a measurable gap even when the UI looks smooth.
const source = '.loop/media/loop-tone.mp4'
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-y',
  '-i',
  '.loop/media/A.mp4',
  '-f',
  'lavfi',
  '-i',
  'sine=frequency=900:duration=10:sample_rate=48000',
  '-map',
  '0:v',
  '-map',
  '1:a',
  '-c:v',
  'copy',
  '-c:a',
  'aac',
  '-ac',
  '2',
  source,
])
await project(
  'live-repeat',
  async ({ page, click, key, jump, btn }) => {
    await jump(30)
    await key('i')
    await jump(60)
    await key('o')
    await jump(0)
    await tapPlayback(page)
    await page.evaluate(() => {
      const canvas = document.querySelector('.stage canvas')
      const ctx = canvas.getContext('2d')
      window.seq = []
      new MutationObserver(() => {
        const frame = Number(canvas.dataset.frame)
        if (!Number.isInteger(frame)) return
        let code = 0
        for (let i = 0; i < 10; i++)
          if (
            ctx.getImageData(((10 + i * 13.5) * canvas.width) / 240, (10 * canvas.height) / 135, 1, 1)
              .data[1] > 128
          )
            code += 1 << i
        window.seq.push({ frame, code, at: performance.now() })
      }).observe(canvas, { attributes: true, attributeFilter: ['data-frame'] })
    })
    const waitAt = (a, b = 300) =>
      page.waitForFunction(
        ([a, b]) => {
          const frame = window.seq.at(-1)?.frame
          return frame >= a && frame < b
        },
        [a, b],
      )
    await click('재생')
    await waitAt(7)
    await click('반복 재생')
    await waitAt(49, 54)
    await key('o')
    await waitAt(34, 39)
    await key('i')
    const start = await page.evaluate(() => window.seq.length)
    await page.waitForFunction((start) => window.seq.length >= start + 42, start)
    const inside = await page.evaluate((start) => window.seq.slice(start + 5).map((s) => s.frame), start)
    await click('반복 재생')
    await waitAt(65)
    await btn('일시 정지').click()
    const result = await page.evaluate(() => {
      const seq = window.seq
      const gaps = seq.slice(1).map((s, i) => s.at - seq[i].at)
      const pcm = window.timelinePcm
      let end = pcm.length
      while (end && !pcm[end - 1]) end--
      let peakStep = 0
      let quiet = 0,
        maxQuiet = 0
      for (let i = window.originSample + 1600; i < end; i++) {
        quiet = Math.abs(pcm[i]) < 0.002 ? quiet + 1 : 0
        maxQuiet = Math.max(maxQuiet, quiet)
        peakStep = Math.max(peakStep, Math.abs(pcm[i] - pcm[i - 1]))
      }
      const { handoffs, missed, underruns, drawn, cycles } = window.__fcStats()
      return {
        peakStep,
        duplicateTags: window.duplicateTags,
        maxQuietMs: maxQuiet / 48,
        audioMs: (end - window.originSample) / 48,
        maxGap: Math.max(...gaps),
        frames: seq.length,
        wrong: seq.filter((s) => s.code !== s.frame).length,
        handoffs,
        missed,
        underruns,
        drawn,
        cycles,
      }
    })
    const report = { ...result, first: Math.min(...inside), last: Math.max(...inside) }
    console.log('live repeat', report)
    assert.ok(report.first >= 34 && report.first < 41 && report.last >= 48 && report.last < 56)
    assert.ok(result.wrong === 0 && result.audioMs > 2800)
    assert.ok(result.maxQuietMs < 2 && result.maxGap < 90)
    assert.ok(result.peakStep < 0.02)
    assert.equal(result.underruns, 0)
    assert.equal(result.handoffs, 4)
    assert.equal(result.frames, result.drawn)
    return report
  },
  [source],
)
