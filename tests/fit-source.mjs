import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
await project('fit-source', async ({ page, click, btn, key, input, jump, total, shot, render, folder }) => {
  await click('클립 B.mp4')
  await key('Delete')
  await total(10)
  await jump(60)
  await key('i')
  await jump(150)
  await key('o')
  await jump(33)
  const open = () => click('B.mp4 미리보기')
  const fit = page.getByLabel('구간 맞추기', { exact: true })
  const span = page.locator('.fit-span.result')
  const audio = page.getByLabel('원본 소리')
  await open()
  assert.equal(await fit.inputValue(), '')
  await input('원본 시작 프레임', 270)
  await fit.selectOption('sourceIn')
  assert.equal(await btn('구간 덮어쓰기').isDisabled(), true)
  await page
    .getByRole('alert')
    .filter({ hasText: /60프레임 부족/ })
    .waitFor()
  await input('원본 시작 프레임', 30)
  await input('원본 끝 프레임', 150)
  for (const [method, time] of [
    ['timelineOut', '00:00:01:00 – 00:00:05:00'],
    ['timelineIn', '00:00:02:00 – 00:00:06:00'],
    ['sourceOut', '00:00:02:00 – 00:00:05:00'],
  ]) {
    await fit.selectOption(method)
    assert.ok((await span.textContent()).includes(time))
  }
  await click('구간에 삽입')
  await total(13)
  await click('실행 취소')
  await total(10)
  await jump(13)
  await open()
  assert.equal(await page.getByLabel('원본 시작 프레임').inputValue(), '30')
  assert.equal(await page.getByLabel('원본 끝 프레임').inputValue(), '150')
  await fit.selectOption('speed')
  await page.locator('.source-fit').getByText('133.333%').waitFor()
  const pitch = page.getByLabel('음높이 유지', { exact: true })
  await pitch.check()
  await pitch.uncheck()
  const wav = async (tag) => {
    await click('내보내기')
    await click('WAV 오디오')
    const d = page.waitForEvent('download')
    const name = folder + '/fit-' + tag + '.wav'
    await click('WAV로 저장')
    await (await d).saveAs(name)
    await page.locator('dialog').waitFor({ state: 'hidden' })
    return readFileSync(name).subarray(44)
  }
  await click('구간 덮어쓰기')
  await total(10)
  const embedded = await wav('with-video')
  await click('실행 취소')
  await open()
  await audio.selectOption('A1')
  await fit.selectOption('speed')
  for (const [width, height] of [
    [1280, 720],
    [390, 844],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height })
    const box = await page
      .locator('dialog')
      .evaluate((d) => ({ width: d.scrollWidth - d.clientWidth, height: d.scrollHeight - d.clientHeight }))
    assert.ok(box.width <= 1 && (width < 900 || box.height <= 1), JSON.stringify({ width, height, box }))
  }
  await shot()
  await key('.')
  await page.locator('.A1 .clip').waitFor()
  assert.equal(await page.locator('.V1 .clip').count(), 3)
  await page.locator('.saved[title="저장됨"]').waitFor()
  await page.reload()
  await page.locator('.A1 .clip').waitFor()
  const separate = await wav('separate')
  assert.ok(embedded.equals(separate), '분리 배치와 내장 음향의 파형이 일치해야 합니다')
  const { codes, output } = await render()
  assert.equal(codes.length, 300)
  for (let f = 0; f < 300; f++)
    assert.equal(codes[f], f >= 60 && f < 150 ? 512 + 30 + Math.floor(((f - 60) * 4) / 3) : f, 'frame ' + f)
  const raw = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', output, '-vn', '-af', 'pan=mono|c0=c0', '-ar', '48000', '-f', 'f32le', 'pipe:1'],
    { maxBuffer: 3000000 },
  )
  const signal = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4)
  const errors = [45, 75, 105, 135].map((f) => {
    const center = (60 + (f - 30) * 0.75) * 1600 + 900
    let moment = 0,
      power = 0
    for (let i = -1500; i <= 1500; i++) {
      const e = signal[center + i] ** 2
      power += e
      moment += e * i
    }
    assert.ok(power > 20)
    return +(moment / power / 48).toFixed(3)
  })
  assert.ok(
    errors.every((x) => Math.abs(x) < 2),
    JSON.stringify(errors),
  )
  return { frames: codes.length, source: 120, target: 90, identical: true, errors }
})
