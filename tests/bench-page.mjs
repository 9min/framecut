// The same two local assets, timeline and preview resolution for the timing
// and retained-object tests. Only the latter test forces garbage collection.
export async function prepareSequence(page) {
  await page.setInputFiles('input[type=file][multiple]', ['.loop/media/A.mp4', '.loop/media/B.mp4'])
  await page.locator('[aria-label="클립 B.mp4"]').waitFor()
  await page.waitForSelector('.saved[title="저장됨"]')
  await page.evaluate(async () => {
    const { restore, save } = await import('/src/store.ts')
    const { clip } = await import('/src/model.ts')
    const { project: p, revision } = await restore()
    const { fillSequence } = await import('/tests/bench-sequence.mjs')
    fillSequence(p, clip)
    await save({ project: p, revision: revision + 1, selection: p.clips[0].id, head: 0 }, {})
  })
  await page.reload()
  await page.locator('canvas[data-frame]').waitFor()
  await page.selectOption('[aria-label="미리보기 해상도"]', '1080')
}
