import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { project } from './edit-kit.mjs'
import { parseCaptions } from '../src/captions.ts'
await project(
  'caption-review',
  async ({ page, click, btn, shot, folder }) => {
    await click('텍스트')
    const long = '오늘은 높은 산에 올라 맑은 하늘을 바라봅니다'
    await page.getByLabel('자막 파일', { exact: true }).setInputFiles({
      name: '자막.srt',
      mimeType: 'text/plain',
      buffer: Buffer.from(
        '1\n00:00:01,000 --> 00:00:04,000\n' +
          long +
          '\n\n2\n00:00:04,000 --> 00:00:04,500\n짧은 시간에 너무 많은 글자',
      ),
    })
    await page.locator('.cues button').nth(1).waitFor()
    await click('자막 가독성 검사')
    const dialog = page.getByRole('dialog', { name: '자막 가독성 검사' })
    await dialog.waitFor()
    const proposed = dialog.locator('.proposed')
    const expected = (await proposed.textContent()).replace('줄바꿈 제안', '')
    assert.equal(expected.split('\n').length, 2)
    assert.equal(expected.replace('\n', ' '), long)
    await click('다음 자막 문제')
    assert.match(
      await dialog
        .locator('.over')
        .allTextContents()
        .then((x) => x.join(',')),
      /초당.*간격 0f/,
    )
    assert.equal(await proposed.count(), 0)
    await click('이전 자막 문제')
    const gap = page.getByLabel('최소 자막 간격')
    await gap.fill('0')
    await gap.press('Enter')
    assert.doesNotMatch(await dialog.locator('.caption-filters').innerText(), /앞 자막과 간격/)
    await shot()
    await click('줄바꿈 적용')
    await dialog.getByRole('status').waitFor()
    assert.equal(await proposed.count(), 0)
    await click('타임라인으로 이동')
    await page.locator('.stage canvas[data-frame="120"]').waitFor()
    const text = page.getByLabel('자막 내용', { exact: true })
    assert.equal(await text.inputValue(), '짧은 시간에 너무 많은 글자')
    const save = async (tag) => {
      const dl = page.waitForEvent('download')
      await click('SRT 저장')
      const path = folder + '/review-' + tag + '.srt'
      await (await dl).saveAs(path)
      return parseCaptions(readFileSync(path, 'utf8')).map((c) => [c.start, c.len, c.text])
    }
    const result = await save('fixed')
    assert.deepEqual(result[0], [30, 90, expected])
    await click('실행 취소')
    await page.locator('.saved[title="저장됨"]').waitFor()
    assert.deepEqual((await save('undo'))[0], [30, 90, long])
    await click('다시 실행')
    await page.locator('.saved[title="저장됨"]').waitFor()
    await page.reload()
    await page.locator('.stage canvas[data-frame]').waitFor()
    await click('텍스트')
    await btn('SRT 저장').waitFor()
    assert.deepEqual(await save('restored'), result)
    await click('편집 명령')
    await page.getByLabel('편집 지시').fill('T1 자막 가독성 검사')
    await click('변경 미리보기')
    await click('화면 조작 실행')
    await dialog.waitFor()
    await page.getByLabel('자막 검사 기준').selectOption('plain')
    await page.setViewportSize({ width: 390, height: 760 })
    assert.ok(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth + 1))
    await shot('-mobile')
    return { fixed: expected, range: [30, 120], regained: true }
  },
  ['A'],
)
