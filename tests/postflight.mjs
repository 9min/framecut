import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { project } from './edit-kit.mjs'

import { referenceLoudness } from '../scripts/measure-output.mjs'

await project(
  'postflight',
  async ({ page, click, key, jump, input, shot, folder }) => {
    await page.evaluate(() => {
      window.released = new Set()
      const revoke = URL.revokeObjectURL.bind(URL)
      URL.revokeObjectURL = (url) => {
        window.released.add(url)
        revoke(url)
      }
    })
    await jump(30)
    await key('i')
    await jump(180)
    await key('o')
    const level = async (name) =>
      parseFloat((await page.locator('[data-output="' + name + '"]').innerText()).replace('−', '-'))
    const begin = async (format) => {
      await click('내보내기')
      const option = page.getByLabel('출력 후 음량 검수')
      assert.ok(!(await option.isChecked()))
      await click('PNG 현재 프레임')
      assert.equal(await option.count(), 0)
      await click(format === 'wav' ? 'WAV 오디오' : 'MP4 영상')
      await option.check()
      if (format === 'mp4') await page.getByLabel('해상도', { exact: true }).selectOption('720')
      await page.getByLabel('내보내기 범위').selectOption('region')
    }
    const results = []
    const measure = async (format) => {
      await begin(format)
      if (format === 'mp4') await shot('-options')
      const output = folder + '/output.' + format
      const job = page.waitForEvent('download', { timeout: 30000 })
      await click(format.toUpperCase() + '로 저장')
      await (await job).saveAs(output)
      await page.locator('[data-output="peak"]').waitFor()
      const integrated = await level('integrated'),
        peak = await level('peak')
      const before = await page.locator('[data-output="before"]').innerText()
      const ff = referenceLoudness(output)
      const samples = Number(
        await page.locator('.delivery-review [data-samples]').getAttribute('data-samples'),
      )
      const pcm = spawnSync(
        'ffmpeg',
        ['-v', 'error', '-i', output, '-vn', '-acodec', 'pcm_f32le', '-f', 'f32le', '-'],
        { maxBuffer: 4 * 1024 * 1024 },
      )
      assert.equal(pcm.status, 0)
      assert.equal(samples, pcm.stdout.byteLength / 8)
      const measured = { integrated, peak, before, ff, samples }
      assert.ok(Math.abs(integrated - ff.integrated) <= 0.11, JSON.stringify(measured))
      assert.ok(Math.abs(peak - ff.peak) <= 0.25, JSON.stringify(measured))
      await input('출력 검수 피크 상한', -12)
      await page.getByText('피크 상한 초과').waitFor()
      const player = page.getByLabel('출력 오디오')
      await page.waitForFunction(() => document.querySelector('.delivery-review audio').readyState >= 1)
      const seconds = await player.evaluate((el) => el.duration)
      assert.ok(Math.abs(seconds - 5) < 0.08, seconds)
      assert.ok(Math.abs(samples / 48000 - seconds) < 0.0001)
      const pos = await page.locator('.stage canvas').getAttribute('data-frame')
      const graph = page.getByRole('button', { name: '순간 음량 그래프에서 이동' })
      const box = await graph.boundingBox()
      await graph.click({ position: { x: box.width * 0.7, y: 14 } })
      assert.ok(await player.evaluate((el) => el.currentTime > 2 && el.currentTime < 4.9))
      await click('출력 소리에서 피크로 이동')
      const tc = await page.getByRole('button', { name: '출력 소리에서 피크로 이동' }).innerText()
      const peakFrame = tc
        .split(' ')
        .at(-1)
        .split(':')
        .reduce((n, s, i) => n * (i === 3 ? 30 : 60) + Number(s), 0)
      assert.ok(Math.abs((await player.evaluate((el) => el.currentTime)) - peakFrame / 30) < 0.001)
      assert.equal(await page.locator('.stage canvas').getAttribute('data-frame'), pos)
      await shot('-' + format)
      if (format === 'mp4') {
        await page.setViewportSize({ width: 390, height: 844 })
        await shot('-mobile')
        assert.ok(await page.locator('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
        await page.setViewportSize({ width: 1440, height: 900 })
      }
      const url = await player.getAttribute('src')
      if (format === 'mp4') {
        await click('타임라인 피크로 이동')
        await page.waitForSelector('.stage canvas[data-frame="' + (30 + peakFrame) + '"]')
      } else await click('편집기로 돌아가기')
      await page.waitForFunction((u) => window.released.has(u), url)
      results.push({ format, seconds, ...measured })
    }
    await measure('wav')
    await measure('mp4')
    assert.equal(results[0].before, results[1].before)
    await page.evaluate(() => {
      window.showSaveFilePicker = async () =>
        (await navigator.storage.getDirectory()).getFileHandle('checked.wav', { create: true })
    })
    await begin('wav')
    await click('폴더 지정 · 디스크에 바로 쓰기')
    await page.locator('[data-output="peak"]').waitFor()
    assert.equal(await level('peak'), results[0].peak)
    await key('Escape')
    await page.locator('dialog').waitFor({ state: 'hidden' })
    await click('V1 켜기/끄기')
    await begin('mp4')
    const silent = page.waitForEvent('download', { timeout: 30000 })
    await click('MP4로 저장')
    await (await silent).saveAs(folder + '/no-track.mp4')
    await page.getByText('출력 파일에 오디오 트랙이 없습니다.').waitFor()
    assert.equal(await page.locator('[data-output="peak"]').count(), 0)
    await click('편집기로 돌아가기')
    await begin('wav')
    await click('폴더 지정 · 디스크에 바로 쓰기')
    await page.getByText('무음', { exact: true }).waitFor()
    assert.ok(Number.isNaN(await level('peak')))
    await click('편집기로 돌아가기')
    await page.evaluate(() => {
      window.showSaveFilePicker = async () => {
        const dir = await navigator.storage.getDirectory()
        return dir.getFileHandle('review-cancel.wav', { create: true })
      }
      const real = FileSystemFileHandle.prototype.getFile
      FileSystemFileHandle.prototype.getFile = async function () {
        if (this.name === 'review-cancel.wav') await new Promise((r) => setTimeout(r, 650))
        return real.call(this)
      }
    })
    await begin('wav')
    await click('폴더 지정 · 디스크에 바로 쓰기')
    await click('검수 중단')
    await page.locator('dialog').waitFor({ state: 'hidden' })
    const retained = await page.evaluate(async () => {
      const f = await (await navigator.storage.getDirectory()).getFileHandle('review-cancel.wav')
      return (await f.getFile()).size
    })
    assert.equal(retained, 44 + 48000 * 5 * 6)
    assert.equal(await page.locator('dialog').count(), 0)
    return { results, direct: true, noAudio: true, silent: true, retained }
  },
  ['A'],
)
