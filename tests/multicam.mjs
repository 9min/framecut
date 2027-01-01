import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { project } from './edit-kit.mjs'
await project('multicam', async ({ page, click, btn, key, jump, input, shot, folder, render }) => {
  await click('클립 B.mp4')
  await key('Delete')
  await click('클립 A.mp4')
  await jump(0)
  await key('Shift+m')
  const wait = (f) => page.locator('.cam-grid canvas[data-frame="' + f + '"]').waitFor()
  await wait(0)
  await page.evaluate(async () => {
    const { Monitor } = await import(
      performance.getEntriesByType('resource').find((r) => new URL(r.name).pathname === '/src/playback.ts')
        .name
    )
    const play = Monitor.prototype.play
    window.plays = 0
    Monitor.prototype.play = function (...args) {
      window.plays++
      window.cams = this
      return play.apply(this, args)
    }
  })
  await click('멀티캠 재생')
  const after = (f) =>
    page.waitForFunction((n) => +document.querySelector('.cam-grid canvas').dataset.frame >= n, f)
  await after(8)
  await key('2')
  await page.locator('canvas[data-camera="2"]').waitFor()
  await after(24)
  await key('1')
  await after(42)
  await click('멀티캠 정지')
  const live = await page.evaluate(() => ({
    plays: window.plays,
    drawn: window.cams.stats.drawn,
    missed: window.cams.stats.missed,
    underruns: window.cams.stats.underruns,
  }))
  assert.equal(live.plays, 1)
  assert.ok(live.drawn > 32)
  await click('전환 취소')
  await click('전환 취소')
  await input('2번 싱크', 7)
  await click('2번 자동 싱크')
  await page.locator('.sync-suggestion').filter({ hasText: /반복/ }).waitFor()
  assert.equal(await page.getByLabel('2번 싱크').inputValue(), '7')
  await click('싱크 분석 닫기')
  const seek = async (f) => {
    await page.getByLabel('멀티캠 위치').fill(String(f))
    await wait(f)
  }
  await seek(60)
  await key('2')
  assert.ok(await btn('타임라인에 적용').isDisabled())
  await seek(150)
  await click('1번 카메라')
  await seek(109)
  await shot()
  await click('타임라인에 적용')
  const count = async (n) => assert.equal(await page.locator('.V1 .clip').count(), n)
  await count(3)
  await click('실행 취소')
  await count(1)
  await click('다시 실행')
  await count(3)
  await page.locator('.saved[title="저장됨"]').waitFor()
  await page.reload()
  await click('프로젝트 메뉴')
  const dl = page.waitForEvent('download')
  await click('원본 포함 백업')
  const file = folder + '/multicam.framecut'
  await (await dl).saveAs(file)
  await page.locator('input[accept=".framecut"]').setInputFiles(file)
  await page
    .locator('output')
    .filter({ hasText: /프로젝트를 열었습니다/ })
    .waitFor()
  await click('클립 B.mp4')
  await click('멀티캠 편집')
  assert.equal(await page.getByLabel('2번 싱크').inputValue(), '7')
  assert.equal(await page.locator('.cam-strip button').count(), 3)
  await click('취소')
  const { codes, output } = await render()
  assert.deepEqual(
    codes,
    Array.from({ length: 300 }, (_, f) => f + (f >= 60 && f < 150 ? 512 + 7 : 0)),
  )
  const pcm = execFileSync('ffmpeg', [
    '-v',
    'error',
    '-ss',
    '3.5',
    '-t',
    '0.05',
    '-i',
    output,
    '-af',
    'pan=mono|c0=c0',
    '-ar',
    '48000',
    '-f',
    'f32le',
    '-',
  ])
  const samples = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.length / 4)
  const power = (hz) =>
    Math.hypot(
      ...[Math.sin, Math.cos].map((fn) =>
        samples.reduce((sum, x, i) => sum + x * fn((2 * Math.PI * hz * i) / 48000), 0),
      ),
    )
  const dominance = power(700) / power(1100)
  assert.ok(dominance > 50)
  return { live, frames: codes.length, offset: 7, masterAudio: dominance, recovered: true }
})
