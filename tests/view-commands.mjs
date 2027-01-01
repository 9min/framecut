import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { project } from './edit-kit.mjs'
await project(
  'view-commands',
  async ({ page, click, btn, shot, folder }) => {
    let picks = 0
    page.on('filechooser', () => picks++)
    await click('편집 명령')
    const review = async (text) => {
      await page.getByLabel('편집 지시').fill(text)
      await click('변경 미리보기')
      await page.locator('.review').waitFor()
    }
    const run = async (text) => {
      await review(text)
      await click('화면 조작 실행')
    }
    await review('미리보기 360p')
    await click('취소')
    assert.equal(await page.getByLabel('미리보기 해상도').inputValue(), '720')
    await run('미리보기 540p')
    assert.equal(await page.getByLabel('미리보기 해상도').inputValue(), '540')
    await run('3.5초로 이동')
    await page.locator('.stage canvas[data-frame="105"]').waitFor()
    await run('1초부터 4초까지 구간 설정')
    await run('구간 반복 켜기')
    await review('구간 WAV 내보내기')
    await shot()
    let downloads = 0
    page.on('download', () => downloads++)
    await click('화면 조작 실행')
    assert.equal(await page.getByLabel('내보내기 범위').inputValue(), 'region')
    assert.equal(await btn('WAV 오디오').getAttribute('aria-pressed'), 'true')
    assert.equal(downloads, 0)
    const dl = page.waitForEvent('download')
    await click('WAV로 저장')
    const file = folder + '/range.wav'
    await (await dl).saveAs(file)
    const duration = Number(
      execFileSync('ffprobe', [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=nw=1:nk=1',
        file,
      ]),
    )
    assert.equal(duration, 3)
    assert.equal(downloads, 1)
    await page.locator('dialog').waitFor({ state: 'hidden' })
    await run('구간 59.94fps 12.5Mbps MP4 내보내기')
    const rateSelect = page.getByLabel('출력 프레임 속도')
    await rateSelect.waitFor()
    assert.equal(await rateSelect.inputValue(), '59.94')
    assert.equal(await page.getByLabel('영상 목표 비트레이트').inputValue(), '12.5')
    await click('닫기')
    assert.equal(downloads, 1)
    await run('구간 해제')
    await run('구간 WAV 내보내기')
    await page.locator('.assistant [role=alert]').filter({ hasText: '구간' }).waitFor()
    assert.equal(downloads, 1)
    await review('미디어에만 가져오기')
    assert.equal(picks, 0)
    const choose = page.waitForEvent('filechooser')
    await click('파일 선택')
    await (await choose).setFiles('.loop/media/B.mp4')
    await btn('B.mp4 미리보기').waitFor()
    assert.equal(picks, 1)
    assert.equal(await page.locator('.clip').count(), 1)
    await click('명령 실행 취소')
    await btn('B.mp4 미리보기').waitFor({ state: 'hidden' })
    assert.equal(await page.locator('.clip').count(), 1)
    await click('명령 실행 취소')
    assert.equal(await page.locator('.clip').count(), 0)
    return { head: 105, duration, downloads, undoSteps: 2 }
  },
  ['A'],
)
