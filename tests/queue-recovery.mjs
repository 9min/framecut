import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { project } from './edit-kit.mjs'

await project(
  'queue-recovery',
  async ({ page, btn, click, input, shot, folder, jump, total }) => {
    let downloads = 0
    page.on('download', () => downloads++)
    const checkpoint = () => page.getByText(/복구 정보 저장됨/).waitFor()
    const enqueue = async (format) => {
      await click('내보내기')
      await click(format)
      await click('대기열에 추가')
      await page.locator('dialog').waitFor({ state: 'hidden' })
    }
    const rows = page.locator('.queue-recover li')
    const jobCount = async () =>
      page.evaluate(async () => {
        const { studioDatabase } = await import('/src/store.ts')
        const db = await studioDatabase()
        const rows = await db.getAll('data', IDBKeyRange.bound('render-input:', 'render-input:\uffff'))
        for (const r of rows)
          if (
            'files' in r.input ||
            r.input.p.notes ||
            r.input.p.assets.some((a) => a.strip || a.poster || a.peaks)
          )
            throw Error('unexpected original or preview in recipe')
        return rows.length
      })
    await click('렌더 대기열')
    await click('대기열 정지')
    await click('닫기')
    await jump(128)
    await enqueue('WAV 오디오')
    await enqueue('PNG 현재 프레임')
    await click('렌더 대기열')
    await click('2번 앞으로')
    await checkpoint()
    assert.equal(await jobCount(), 2)
    const popup = page.waitForEvent('popup')
    await page.evaluate(() => {
      window.open('about:blank', '_blank')
    })
    const other = await popup
    try {
      await other.goto('http://127.0.0.1:5180')
      await other.getByRole('button', { name: '렌더 대기열', exact: true }).click()
      await other.getByText('여러 버전을 차례로 출력하세요').waitFor()
      assert.equal(
        await other.evaluate(async () => {
          const { journal } = await import('/src/queue-recovery.ts')
          await journal.refresh()
          return journal.get().items.length
        }),
        0,
      )
    } finally {
      await other.close()
    }
    await click('닫기')
    await page.locator('.V1 .clip').click()
    await input('길이 초', 2)
    await page.locator('.saved[title="저장됨"]').waitFor()
    await page.reload()
    await total(2)
    await click('렌더 대기열')
    await rows.nth(1).waitFor()
    assert.match(await rows.first().innerText(), /png/i)
    await shot()
    await rows.nth(1).getByRole('button', { name: '작업 복구' }).click()
    await btn('대기열 재개').waitFor()
    assert.equal(await page.locator('.queue-list [data-status=waiting]').count(), 1)
    await checkpoint()
    assert.equal(await rows.count(), 1)
    assert.equal(downloads, 0)
    await click('대기열 재개')
    await btn('1번 저장').waitFor({ timeout: 18000 })
    assert.equal(downloads, 0)
    // A ready but unsaved output should still have a recipe after the tab closes.
    await page.reload()
    await total(2)
    await click('렌더 대기열')
    await rows.nth(1).waitFor()
    await rows.filter({ hasText: /wav/i }).getByRole('button', { name: '작업 복구' }).click()
    await btn('대기열 재개').waitFor()
    await checkpoint()
    await click('대기열 재개')
    await btn('1번 저장').waitFor({ timeout: 18000 })
    assert.equal(downloads, 0)
    const dl = page.waitForEvent('download')
    await click('1번 저장')
    const file = folder + '/recovered.wav'
    await (await dl).saveAs(file)
    const wav = readFileSync(file)
    assert.equal(wav.length, 44 + 10 * 48000 * 6)
    const peaks = Array.from({ length: 10 }, (_, i) => {
      let peak = 0
      for (let s = 24000; s < 26400; s++)
        peak = Math.max(peak, Math.abs(wav.readIntLE(44 + (48000 * i + s) * 6, 3)))
      return peak
    })
    assert.ok(
      peaks.every((p) => p > 50000),
      JSON.stringify(peaks),
    )
    await page.getByRole('button', { name: /복구 목록에서 삭제/ }).click()
    await click('복구 정보 삭제')
    await rows.first().waitFor({ state: 'hidden' })
    assert.equal(await jobCount(), 0)
    await click('닫기')
    await page.reload()
    await total(2)
    await click('렌더 대기열')
    await page.getByText('여러 버전을 차례로 출력하세요').waitFor()
    assert.equal(await rows.count(), 0)
    assert.equal(downloads, 1)
    return { wav: wav.length, peaks, restoredReady: true, paused: true, downloads }
  },
  ['A'],
)
