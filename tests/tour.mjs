import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
const folder = '.loop/evidence/' + (process.env.RUN || 'tour')
mkdirSync(folder, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const original = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
const origin = 'http://127.0.0.1:5180'
const btn = (p, name) => p.getByRole('button', { name, exact: true })
try {
  original.on('pageerror', (e) => errors.push(e.message))
  await original.goto(origin)
  await original.waitForSelector('.stage canvas[data-frame]')
  const counts = await original.evaluate(async () => {
    const { restore, save } = await import('/src/store.ts')
    const { plan } = await import('/src/commands.ts')
    const { project: p, revision } = await restore()
    const [peaks, pines, creek, cliffs, lake, , track, one, two] = p.clips
    const scenes = [peaks, pines, creek, cliffs, lake]
    const proposal = plan(p, [
      { type: 'rename', title: 'Dolomiti · 빛의 여정' },
      ...p.clips.slice(1, 6).map((c) => ({ type: 'change', id: c.id, patch: { offset: 18 } })),
      { type: 'speed', id: creek.id, from: 60, to: 140 },
      ...scenes.map((c, i) => ({
        type: 'transition',
        id: c.id,
        kind: i === 2 ? 'white' : 'dissolve',
        frames: [24, 14, 10, 20, 28][i],
      })),
      { type: 'change', id: peaks.id, patch: { brightness: 86, saturation: 88 } },
      { type: 'change', id: one.id, patch: { text: '숲을 따라 걷다', size: 52 } },
      { type: 'change', id: two.id, patch: { text: '구름이 걷히는 순간', size: 52 } },
      {
        type: 'captionStyle',
        id: one.id,
        patch: { box: '#111821', opacity: 62, outline: 0, weight: 'normal' },
        all: true,
      },
      { type: 'fade', id: track.id, side: 'in', frames: 22 },
      { type: 'mixer', bus: 'master', patch: { gain: -1 } },
      { type: 'caption', text: 'D O L O M I T I', a: 12, b: 150 },
      { type: 'caption', text: '이탈리아 북부  ·  해 질 무렵', a: 764, b: 877 },
      { type: 'marker', frame: 448 },
    ])
    const [intro, outro] = proposal.project.clips.slice(-2)
    const style = [
      { type: 'change', id: intro.id, patch: { y: -1, size: 90 } },
      {
        type: 'captionStyle',
        id: intro.id,
        patch: { face: 'serif', color: '#fffbed', outline: 2, weight: 'normal' },
      },
      { type: 'change', id: outro.id, patch: { y: 31, size: 46 } },
      { type: 'captionStyle', id: outro.id, patch: { face: 'sans', outline: 6, weight: 'normal' } },
      ...[
        [intro, 12, 0, 98],
        [intro, 37, 100, 99],
        [intro, 121, 100, 104],
        [intro, 149, 0, 105],
        [outro, 764, 0, 100],
        [outro, 783, 100, 100],
        [outro, 852, 100, 100],
        [outro, 876, 0, 100],
      ].map(([c, frame, opacity, scale]) => ({
        type: 'keyframe',
        id: c.id,
        frame,
        patch: { opacity, scale },
      })),
    ]
    const q = plan(proposal.project, style).project
    await save({ project: q, selection: peaks.id, head: 72, revision: revision + 1 }, {})
    return {
      operations: style.length + proposal.changes.length,
      crossings: q.clips.filter((c) => c.exit).length,
      titles: q.clips.filter((c) => c.lane === 'T1').length,
    }
  })
  assert.equal(counts.crossings, 5)
  await original.reload()
  await original.waitForSelector('.stage canvas[data-frame="72"]')
  await btn(original, '프로젝트 메뉴').click()
  const dl = original.waitForEvent('download')
  await btn(original, '원본 포함 백업').click()
  const file = folder + '/Dolomiti.framecut'
  await (await dl).saveAs(file)
  const p = await browser.newPage({ viewport: { width: 1550, height: 970 } })
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(origin)
  await p.getByTestId('archive').setInputFiles(file)
  await btn(p, '클립 D O L O M I T I').waitFor({ timeout: 18000 })
  await p.waitForSelector('.saved[title="저장됨"]')
  await p.reload()
  counts.restored = await p.evaluate(async () => {
    const { restore } = await import('/src/store.ts')
    const { seams } = await import('/src/transitions.ts')
    const { project } = await restore()
    return [...seams(project, 0, 900).values()].filter((x) => x.after).length
  })
  await btn(p, '재생 위치').click()
  const loc = p.getByLabel('재생 위치', { exact: true })
  await loc.fill('2.4')
  await loc.press('Enter')
  await p.waitForSelector('.stage canvas[data-frame="72"]')
  await p.locator('.V1 .clip').first().click()
  await p.locator('.transition-ui summary').click()
  await p.waitForTimeout(400)
  await p.screenshot({ path: folder + '/Dolomiti.png' })
  await btn(p, '내보내기').click()
  const movie = folder + '/Dolomiti.mp4'
  const out = p.waitForEvent('download', { timeout: 65000 })
  await btn(p, 'MP4로 저장').click()
  await (await out).saveAs(movie)
  const streams = JSON.parse(
    execFileSync('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'stream=codec_name,width,height,nb_frames,duration,sample_rate',
      '-of',
      'json',
      movie,
    ]),
  ).streams
  const dip = execFileSync('ffmpeg', [
    '-v',
    'error',
    '-ss',
    '14.933333',
    '-i',
    movie,
    '-frames:v',
    '1',
    '-vf',
    'scale=32:18',
    '-pix_fmt',
    'gray',
    '-f',
    'rawvideo',
    '-',
  ])
  counts.dipMean = dip.reduce((sum, x) => sum + x, 0) / dip.length
  writeFileSync(folder + '/crossings.json', JSON.stringify(counts, null, 2))
  assert.equal(counts.restored, counts.crossings, 'broken transition targets after restore')
  assert.ok(counts.dipMean > 225, 'white dip missing at frame 448')
  assert.equal(+streams[0].nb_frames, 900)
  assert.equal(+streams[0].width, 1920)
  assert.equal(+streams[0].height, 1080)
  assert.equal(+streams[1].sample_rate, 48000)
  assert.deepEqual(errors, [])
  writeFileSync(folder + '/tour.json', JSON.stringify({ counts, streams, errors }, null, 2))
  console.log('PASS tour', counts)
} finally {
  await browser.close()
}
