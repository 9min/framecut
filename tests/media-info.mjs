import { project } from './edit-kit.mjs'
import { sixtySource } from './sixty-fixture.mjs'
import { execFileSync } from 'node:child_process'
import { statSync } from 'node:fs'
import assert from 'node:assert/strict'
const sixty = sixtySource('spec', true)
const variable = sixty.replace('sixty-source', 'vfr')
const film = sixty.replace('sixty-source', 'film')
const audio = sixty.replace('sixty-source.mp4', 'voice.m4a')
for (const [path, filter] of [
  [variable, "select='if(lt(n,60),1,not(mod(n,2)))'"],
  [film, 'fps=24000/1001'],
]) {
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-i',
    sixty,
    '-vf',
    filter + ',scale=960:540',
    '-fps_mode',
    'vfr',
    '-c:v',
    'libx264',
    '-threads',
    '3',
    '-preset',
    'veryfast',
    '-an',
    path,
  ])
}
execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', sixty, '-vn', '-c:a', 'copy', audio])
await project(
  'media-info',
  async ({ page, click, shot }) => {
    await page.locator('.A1 .clip').waitFor()
    await page.waitForSelector('.saved[title="저장됨"]')
    await page.reload()
    await page.waitForSelector('canvas[data-frame]')
    const info = await page.evaluate(async () => {
      const { restore } = await import('/src/store.ts')
      const { project } = await restore()
      return Object.fromEntries(project.assets.map((a) => [a.name, a.info]))
    })
    console.log(info)
    const hd = info['spec-sixty-source.mp4']
    assert.equal(hd.videoCodec, 'avc')
    assert.equal(hd.estimatedFps, 60)
    assert.equal(hd.unevenTiming, false)
    assert.ok(hd.sampledFrames >= 256 && hd.sampledFrames < 300)
    assert.equal(hd.bytes, statSync(sixty).size)
    assert.equal(hd.containerBps, Math.round((8 * hd.bytes) / 5))
    assert.equal(info['spec-film.mp4'].estimatedFps, 23.976)
    assert.equal(info['spec-vfr.mp4'].unevenTiming, true)
    assert.ok(Math.abs(info['spec-vfr.mp4'].estimatedFps - 36) < 1)
    const sound = info['spec-voice.m4a']
    assert.equal(sound.sampleRate, 48000)
    assert.equal(sound.channels, 1)
    assert.equal(sound.audioCodec, 'aac')
    assert.equal(sound.estimatedFps, undefined)
    const details = page.locator('.source-specs')
    async function inspect(name, pattern, suffix) {
      await click(name + ' 미리보기')
      await details.locator('summary').click()
      assert.match(await details.innerText(), pattern)
      assert.ok(await details.evaluate((d) => d.scrollWidth <= d.clientWidth + 1))
      if (name.endsWith('.mp4'))
        await page.waitForFunction(() => document.querySelector('.source-view video')?.readyState >= 2)
      await shot(suffix)
      await click('닫기')
    }
    await inspect('spec-sixty-source.mp4', /60 fps[\s\S]*AAC · 48 kHz · 1채널[\s\S]*Shift\+P/, '-sixty')
    await click('프록시 관리')
    await page
      .locator('.proxy-rows')
      .getByText(/원본 60 fps/)
      .waitFor()
    await click('편집기로 돌아가기')
    await page.setViewportSize({ width: 1024, height: 680 })
    await inspect('spec-film.mp4', /23\.976 fps/, '-film')
    await inspect('spec-vfr.mp4', /간격이 일정하지/, '-vfr')
    const nav = page.getByRole('navigation')
    await nav.getByRole('button', { name: '오디오', exact: true }).click()
    await inspect('spec-voice.m4a', /AAC · 48 kHz · 1채널/, '-audio')
    await nav.getByRole('button', { name: '미디어', exact: true }).click()
    await click('프로젝트 메뉴')
    await click('여행 필름 샘플 열기')
    await click('Dolomites.mp4 미리보기')
    await details.locator('summary').click()
    await details.getByText('영상 코덱').waitFor()
    await shot('-example')
    return info
  },
  [sixty, variable, film, audio],
)
