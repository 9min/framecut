import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { project } from './edit-kit.mjs'
mkdirSync('.loop/media', { recursive: true })
const file = '.loop/media/voice.mp4'
execFileSync('say', [
  '-v',
  'Yuna',
  '-o',
  '.loop/media/voice.aiff',
  '안녕하세요. 오늘은 아름다운 산과 바다를 보러 갑니다. 다음 장면에서는 푸른 하늘이 보입니다.',
])
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-y',
  '-i',
  '.loop/media/A.mp4',
  '-i',
  '.loop/media/voice.aiff',
  '-map',
  '0:v',
  '-map',
  '1:a',
  '-c:v',
  'copy',
  '-c:a',
  'aac',
  '-ar',
  '48000',
  '-shortest',
  file,
])
await project(
  'voice',
  async ({ page, click, key, jump, shot, folder }) => {
    const denied = await fetch('http://127.0.0.1:5180/__framecut/speech', {
      method: 'POST',
      headers: {
        'X-Framecut-Voice': 'ko',
        'Content-Type': 'application/octet-stream',
        Origin: 'https://untrusted.invalid',
      },
      body: new Uint8Array(16000),
    })
    assert.equal(denied.status, 403)
    await jump(30)
    await key('q')
    await click('텍스트')
    await click('음성으로 편집 · 자동 자막')
    await click('이 기기에서 음성 인식')
    const first = page.getByLabel('1번 대사', { exact: true })
    await first.waitFor({ timeout: 35000 })
    const lines = await page.locator('.speech-lines textarea').evaluateAll((a) => a.map((x) => x.value))
    assert.ok(/바다|장면|하늘/.test(lines.join(' ')), JSON.stringify(lines))
    await shot()
    await first.fill('편집한 첫 문장입니다.')
    const out = page.waitForEvent('download')
    await click('선택 대사 SRT 저장')
    await (await out).saveAs(folder + '/speech.srt')
    assert.ok(readFileSync(folder + '/speech.srt', 'utf8').includes('편집한 첫 문장입니다.'))
    await click('선택 대사를 자막으로 추가')
    assert.equal(await page.locator('.T1 .clip').count(), lines.length)
    await page.getByRole('button', { name: '클립 편집한 첫 문장입니다.' }).waitFor()
    await click('실행 취소')
    assert.equal(await page.locator('.T1 .clip').count(), 0)
    const duration = async () => page.locator('.times span').last().textContent()
    const before = await duration()
    await click('편집 명령')
    await page.getByLabel('편집 지시').fill('자동 자막')
    await click('변경 미리보기')
    await click('이 기기에서 음성 인식')
    await first.waitFor({ timeout: 35000 })
    await click('대사로 컷 편집')
    await page.getByLabel('1번 대사 선택').check()
    await click('선택 대사 구간 리플 삭제')
    const after = await duration()
    assert.notEqual(before, after)
    await click('실행 취소')
    assert.equal(await duration(), before)
    await click('클립 voice.mp4')
    if (!(await page.getByLabel('편집 지시').isVisible())) await click('편집 명령')
    await page.getByLabel('편집 지시').fill('속도 125% 음높이 유지')
    await click('변경 미리보기')
    await page
      .getByText(/125% · 음높이 유지/)
      .first()
      .waitFor()
    await click('한 번에 적용')
    await click('명령 닫기')
    await click('텍스트')
    await click('음성으로 편집 · 자동 자막')
    await click('이 기기에서 음성 인식')
    await first.waitFor({ timeout: 35000 })
    const stretched = await page.locator('.speech-lines textarea').evaluateAll((a) => a.map((x) => x.value))
    assert.ok(/바다|장면|하늘/.test(stretched.join(' ')), JSON.stringify(stretched))
    return { lines, before, after, undo: true, denied: denied.status, stretched }
  },
  [file],
)
