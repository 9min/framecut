import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const folder = '.loop/evidence/' + (process.env.RUN || '041')
mkdirSync(folder, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.setDefaultTimeout(8000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
try {
  await page.goto('http://127.0.0.1:5180')
  await page.waitForSelector('canvas[data-frame]')
  await page.setInputFiles('input[type=file][multiple]', ['.loop/media/A.mp4', '.loop/media/B.mp4'])
  await page.locator('[aria-label="클립 B.mp4"]').waitFor()
  await page.locator('.saved[title="저장됨"]').waitFor()
  await page.evaluate(async () => {
    const { restore, save } = await import('/src/store.ts')
    const { clip } = await import('/src/model.ts')
    const { project: p, revision } = await restore()
    const [a, b] = p.assets.slice(-2)
    p.clips = []
    for (let i = 0; i < 12; i++)
      p.clips.push(
        { ...clip(i % 2 ? a : b, 150 * i), len: 150, offset: (i * 7) % 150 },
        {
          ...clip(i % 2 ? b : a, 150 * i, 'V2'),
          len: 150,
          offset: (i * 11) % 150,
          scale: 30,
          x: 25,
          y: 25,
          gain: -9,
        },
      )
    p.clips.push({ ...clip(undefined, 0), text: '브라우저 편집 시험', len: 1800 })
    await save({ project: p, revision: revision + 1, selection: p.clips[0].id, head: 0 }, {})
  })
  await page.reload()
  await page.waitForSelector('canvas[data-frame]')
  await page.selectOption('[aria-label="미리보기 해상도"]', '1080')
  await page.evaluate(async () => {
    await document.fonts.ready
    window.pressSamples = []
    window.addEventListener(
      'pointerdown',
      (e) => {
        const node = e.target.closest('.clip')
        if (!node) return
        const t = performance.now()
        const check = () => {
          if (node.classList.contains('selected')) window.pressSamples.push(performance.now() - t)
          else if (performance.now() - t < 1000) requestAnimationFrame(check)
        }
        requestAnimationFrame(check)
      },
      true,
    )
  })
  const pause = page.getByRole('button', { name: '일시 정지', exact: true })
  await page.getByRole('button', { name: '재생', exact: true }).click()
  await page.waitForFunction(() => window.__fcStats().drawn > 4)
  const pos = await page.locator('.V1 .clip').evaluateAll((nodes) =>
    nodes.slice(0, 6).map((n) => {
      const b = n.getBoundingClientRect()
      return [b.left + b.width / 2, b.top + b.height / 2]
    }),
  )
  for (let i = 0; i < 100; i++) {
    const index = (i + 1) % 6
    await page.mouse.click(...pos[index])
    await page.waitForTimeout(65)
    if (!(await pause.count())) break
  }
  const report = await page.evaluate(() => {
    const { drawn, missed, underruns, maxGap } = window.__fcStats()
    return {
      count: window.pressSamples.length,
      drawn,
      missed,
      underruns,
      maxGap,
      p95: window.pressSamples.toSorted((a, b) => a - b)[Math.ceil(window.pressSamples.length * 0.95) - 1],
      samples: window.pressSamples,
      frame: Number(document.querySelector('canvas').dataset.frame),
    }
  })
  report.running = !!(await pause.count())
  writeFileSync(folder + '/live.json', JSON.stringify(report, null, 2))
  console.log('live selection', { ...report, samples: undefined })
  assert.equal(report.running, true, 'selecting clips interrupted playback')
  assert.equal(report.count, 100)
  assert.ok(report.drawn > 160 && report.p95 < 80 && report.frame > 160 && report.frame < 600)
  assert.deepEqual(errors, [])
  await pause.click()
} finally {
  await browser.close()
}
