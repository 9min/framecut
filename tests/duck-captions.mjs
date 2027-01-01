import { project } from './edit-kit.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
const dir = '.loop/evidence/' + (process.env.RUN || 'local')
mkdirSync(dir, { recursive: true })
const music = dir + '/music.wav'
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-y',
  '-f',
  'lavfi',
  '-i',
  'sine=frequency=220:sample_rate=48000:duration=10',
  music,
])
await project(
  'duck-captions',
  async ({ page, click, key, shot, folder }) => {
    const command = async (prompt, check) => {
      await click('편집 명령')
      await page.getByLabel('편집 지시').fill(prompt)
      await click('변경 미리보기')
      if (check) await page.getByText(check).waitFor()
      await click('한 번에 적용')
      await click('명령 닫기')
    }
    await command(
      '1초부터 3초까지 자막 첫 질문\n3.2초부터 4초까지 자막 첫 답변\n6초부터 8초까지 자막 마지막 인사',
    )
    await click('T1 켜기/끄기')
    await click('클립 music.wav')
    await click('자동 덕킹')
    const lane = page.getByLabel('기준 트랙')
    assert.equal(await lane.inputValue(), 'V1')
    await lane.selectOption('T1')
    assert.match(await lane.locator('option:checked').innerText(), /숨김/)
    assert.equal(await page.getByText('감지 기준', { exact: true }).count(), 0)
    await click('구간 분석')
    await page.getByText('2개 구간 · 키프레임 8개').waitFor()
    await shot()
    await click('덕킹 적용')
    await page.locator('.volume-ui summary').click()
    // The graph mounts with the on-demand inspector fields.
    await page.locator('.volume-ui svg[role="img"]').waitFor()
    const dots = page.locator('.volume-ui circle')
    assert.equal(await dots.count(), 8)
    await key('Meta+z')
    assert.equal(await dots.count(), 0)
    await command('T1 기준 덕킹 -9dB', /T1 기준 덕킹 · 2개 구간/)
    await click('V1 켜기/끄기')
    await page.waitForSelector('.saved[title="저장됨"]')
    await page.reload()
    await page.locator('.A1 .clip').waitFor()
    await click('내보내기')
    await click('WAV 오디오')
    const dl = page.waitForEvent('download')
    await click('WAV로 저장')
    const wav = folder + '/duck-captions.wav'
    await (await dl).saveAs(wav)
    const raw = execFileSync(
      'ffmpeg',
      ['-v', 'error', '-i', wav, '-af', 'pan=mono|c0=c0', '-f', 'f32le', 'pipe:1'],
      { maxBuffer: 3e6 },
    )
    const pcm = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4)
    const energy = (t) => {
      const i = Math.round(t * 48000)
      let sum = 0
      for (let j = 0; j < 4800; j++) sum += pcm[i + j] ** 2
      return 10 * Math.log10(sum)
    }
    const at = (t) => +(energy(t) - energy(0.2)).toFixed(3)
    const speech = [1.5, 3.04, 3.5, 6.5, 7.8].map(at),
      other = [0.5, 4.5, 5.5, 8.5, 9.5].map(at)
    assert.ok(
      speech.every((x) => Math.abs(x + 9) < 0.02),
      JSON.stringify(speech),
    )
    assert.ok(
      other.every((x) => Math.abs(x) < 0.02),
      JSON.stringify(other),
    )
    return { speech, other, undo: true, keys: 8 }
  },
  ['A', music],
)
