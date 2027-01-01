export async function dualTimeline(page) {
  await page.goto(process.env.FRAMECUT_RECHECK === '1' ? 'http://127.0.0.1:5194' : 'http://127.0.0.1:5180')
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
}
