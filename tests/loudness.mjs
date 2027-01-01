import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { project } from './edit-kit.mjs'

await project('loudness', async ({ page, click, key, jump, btn, input, shot, folder }) => {
  const value = async (name) =>
    parseFloat((await page.locator('[data-level="' + name + '"]').innerText()).replace('−', '-'))
  const scan = async () => {
    await click('음량 측정')
    await btn('다시 측정').waitFor()
    return {
      integrated: await value('integrated'),
      peak: await value('peak'),
      momentary: await value('momentary'),
    }
  }
  const compare = async (result, name) => {
    await click('내보내기')
    await click('WAV 오디오')
    const job = page.waitForEvent('download')
    await click('WAV로 저장')
    const path = folder + '/loudness-' + name + '.wav'
    await (await job).saveAs(path)
    await page.locator('dialog').waitFor({ state: 'hidden' })
    const ff = spawnSync(
      'ffmpeg',
      [
        '-hide_banner',
        '-nostats',
        '-i',
        path,
        '-af',
        'ebur128=peak=true:framelog=verbose',
        '-f',
        'null',
        '-',
      ],
      { encoding: 'utf8' },
    )
    assert.equal(ff.status, 0, ff.stderr)
    const integrated = Number(ff.stderr.match(/\bI:\s*(-?[\d.]+) LUFS/)[1]),
      peak = Number(ff.stderr.match(/Peak:\s*(-?[\d.]+) dBFS/)[1])
    assert.ok(Math.abs(result.integrated - integrated) <= 0.11, JSON.stringify({ result, integrated }))
    assert.ok(Math.abs(result.peak - peak) <= 0.25, JSON.stringify({ result, peak }))
    return { integrated, peak }
  }
  const open = () => click('오디오 트랙 믹서')
  await open()
  const before = await scan()
  await shot()
  const graph = btn('순간 음량 그래프에서 이동')
  await graph.focus()
  await key('ArrowRight')
  const time = await graph.locator('span').innerText()
  const target = time
    .split(' · ')[0]
    .split(':')
    .reduce((n, s, i) => n * (i === 3 ? 30 : 60) + Number(s), 0)
  assert.ok(target > 6 && target < 30)
  await key('Enter')
  await page.locator('canvas[data-frame="' + target + '"]').waitFor()
  const box = await graph.boundingBox()
  await graph.click({ position: { x: box.width * 0.75, y: 12 } })
  await page.waitForFunction(() => +document.querySelector('.stage canvas').dataset.frame > 400)
  await click('트루 피크로 이동')
  await click('닫기')
  const reference = await compare(before, 'before')
  await open()
  await scan()
  await input('목표 통합 음량', -5)
  await input('트루 피크 상한', -9)
  await page.getByText(/피크 또는 게인 한도 우선/).waitFor()
  await click('마스터 게인 적용')
  const gain = Number(await page.getByLabel('마스터 게인 값').inputValue())
  assert.ok(gain < 0)
  const after = await scan()
  assert.ok(after.peak <= -9 && after.peak >= -9.2)
  assert.ok(Math.abs(after.integrated - before.integrated - gain) < 0.11)
  await shot('-after')
  await click('닫기')
  const output = await compare(after, 'after')
  await key('Control+z')
  await jump(90)
  await key('i')
  await jump(150)
  await key('o')
  await open()
  assert.equal(await page.getByLabel('마스터 게인 값').inputValue(), '0')
  await page.getByLabel('음량 측정 범위').selectOption('range')
  const range = await scan()
  assert.ok(Number.isFinite(range.peak))
  assert.equal(await btn('마스터 게인 적용').count(), 0)
  await click('마스터 소리 끄기')
  const quiet = await scan()
  assert.ok(Number.isNaN(quiet.peak))
  await page.getByText(/들리는 소리가 없습니다/).waitFor()
  await click('마스터 소리 끄기')
  await click('닫기')
  await click('편집 명령')
  await page.getByLabel('편집 지시').fill('마스터 -26 LUFS 트루 피크 -2 dBTP')
  await click('변경 미리보기')
  await page
    .getByText(/통합 .* LUFS · 트루 피크/)
    .first()
    .waitFor()
  await click('한 번에 적용')
  await click('명령 닫기')
  await open()
  const fromChat = await scan()
  assert.ok(Math.abs(fromChat.integrated + 26) < 0.11, JSON.stringify(fromChat))
  return { before, reference, gain, after, output, range, fromChat }
})
