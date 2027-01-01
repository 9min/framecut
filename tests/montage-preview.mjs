import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { project } from './edit-kit.mjs'
const footage = ['15708456', '15448879', '16290365', '5688784', '9974249', '4087304']
await project(
  'montage-preview',
  async ({ page, click, key, btn, jump, shot, folder }) => {
    const primary = page.locator('.stage canvas')
    const paper = page.locator('dialog .montage-review canvas')
    const frame = (f) => page.locator('dialog .montage-review canvas[data-frame="' + f + '"]').waitFor()
    const at = (f) => page.locator('.stage canvas[data-frame="' + f + '"]').waitFor()
    const read = (c) =>
      c.evaluate((el) => {
        const sample = document.createElement('canvas')
        sample.width = 64
        sample.height = 36
        const ctx = sample.getContext('2d')
        ctx.drawImage(el, 0, 0, 64, 36)
        return [...ctx.getImageData(0, 0, 64, 36).data]
      })
    await click('클립 15708456.mp4')
    await key('Delete')
    await page.locator('.V1 .clip').waitFor({ state: 'detached' })
    await click('가져오기 옵션')
    const choose = page.waitForEvent('filechooser')
    await click('미디어에만 가져오기')
    await (await choose).setFiles(footage.slice(1).map((n) => 'public/demo/' + n + '.mp4'))
    await btn('4087304.mp4 미리보기').waitFor({ timeout: 30000 })
    await click('클립 Altitude.m4a')
    await click('편집 명령')
    await click('강세 찾기')
    await page.getByLabel('강세 민감도').evaluate((e) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '80')
      e.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await page.getByLabel('강세 최소 간격').selectOption('9')
    await page.getByLabel('강세 선택 간격').selectOption('8')
    await click('변경 미리보기')
    await click('한 번에 적용')
    await click('명령 닫기')
    const markerLabels = await page.locator('.marker').evaluateAll((ms) => ms.map((m) => m.title))
    assert.equal(markerLabels.length, 8, JSON.stringify(markerLabels))
    await jump(82)
    await click('가져오기 옵션')
    await click('마커에 자동 배치')
    await page.getByLabel('마커 배치 범위').selectOption('all')
    await click('모두 추가')
    await page.getByLabel('끝까지 순서 반복').check()
    await btn('8컷 배치').waitFor()
    await shot('-list')
    await page.evaluate(() => {
      window.voices = 0
      const play = AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start = function (...args) {
        window.voices++
        return play.apply(this, args)
      }
    })
    await click('미리 재생')
    await page.waitForFunction(
      () => Number(document.querySelector('.montage-review canvas')?.dataset.frame) >= 5 && window.voices > 0,
    )
    await key('k')
    await btn('배치 재생').waitFor()
    await click('배치 다음 컷')
    await frame(120)
    const expected = await read(paper)
    await shot()
    await click('배치 다음 프레임')
    await frame(121)
    await click('배치 이전 컷')
    await frame(120)
    await key('ArrowLeft')
    await frame(119)
    await click('배치 다음 컷')
    await frame(120)
    await page.setViewportSize({ width: 390, height: 740 })
    await shot('-mobile')
    await page.setViewportSize({ width: 1440, height: 900 })
    await key('End')
    await paper.locator('xpath=..').getByRole('button', { name: '배치 다음 프레임' }).waitFor()
    await click('배치 반복 재생')
    await click('배치 재생')
    await page.waitForFunction(
      () => Number(document.querySelector('.montage-review canvas')?.dataset.frame) < 12,
    )
    await click('목록으로')
    await btn('8컷 배치').waitFor()
    await at(82)
    assert.equal(await page.locator('.V1 .clip').count(), 0)
    await click('미리 재생')
    await btn('배치 일시 정지').waitFor()
    await key('Escape')
    await btn('8컷 배치').waitFor()
    await at(82)
    await click('미리 재생')
    await btn('배치 일시 정지').waitFor()
    await click('8컷 배치')
    await page.locator('.V1 .clip').nth(7).waitFor()
    const starts = await page
      .locator('.V1 .clip')
      .evaluateAll((cs) => cs.map((c) => Number(c.dataset.start)).sort((a, b) => a - b))
    assert.deepEqual(starts, [0, 120, 240, 360, 480, 600, 720, 840])
    await jump(120)
    assert.deepEqual(await read(primary), expected)
    await page.locator('.saved[title="저장됨"]').waitFor()
    await shot('-applied')
    await click('프로젝트 메뉴')
    const dl = page.waitForEvent('download', { timeout: 30000 })
    await click('원본 포함 백업')
    const path = folder + '/Altitude.framecut'
    await (await dl).saveAs(path)
    await click('프로젝트 메뉴')
    await page.locator('dialog').getByRole('button', { name: '새 프로젝트', exact: true }).click()
    await page.locator('.empty-stage').waitFor()
    await page.getByTestId('archive').setInputFiles(path)
    await page.locator('.V1 .clip').nth(7).waitFor({ timeout: 30000 })
    await jump(120)
    assert.deepEqual(await read(primary), expected)
    const dlMovie = page.waitForEvent('download', { timeout: 90000 })
    await click('내보내기')
    await click('MP4로 저장')
    const movie = folder + '/Altitude.mp4'
    await (await dlMovie).saveAs(movie)
    const decode = (path, options) =>
      execFileSync('ffmpeg', ['-v', 'error', '-i', path, ...options, 'pipe:1'], {
        maxBuffer: 12 * 1024 * 1024,
      })
    const picture = (path) =>
      decode(path, [
        '-an',
        '-vf',
        'scale=64:36:flags=area,format=rgb24',
        '-fps_mode',
        'passthrough',
        '-f',
        'rawvideo',
      ])
    const master = picture(movie)
    const block = 64 * 36 * 3
    assert.equal(master.length, 960 * block)
    const inputs = footage.map((id) => picture('public/demo/' + id + '.mp4'))
    let worst = 0
    for (let frame = 0; frame < 960; frame++) {
      const input = inputs[Math.floor(frame / 120) % inputs.length]
      let err = 0
      for (let j = 0; j < block; j++)
        err += Math.abs(master[frame * block + j] - input[(frame % 120) * block + j])
      worst = Math.max(worst, err / block)
    }
    assert.ok(worst < 6, 'frame error ' + worst)
    const sound = (path) => {
      const data = decode(path, ['-vn', '-ac', '1', '-ar', '48000', '-f', 'f32le'])
      return new Float32Array(data.buffer, data.byteOffset, data.byteLength / 4)
    }
    const music = sound('public/demo/Altitude.m4a'),
      actual = sound(movie)
    const windows = [1, 8, 16, 24, 30].map((t) => {
      let xx = 0,
        yy = 0,
        xy = 0
      for (let i = t * 48000; i < (t + 1) * 48000; i++) {
        xx += music[i] ** 2
        yy += actual[i] ** 2
        xy += music[i] * actual[i]
      }
      return { t, correlation: xy / Math.sqrt(xx * yy) }
    })
    assert.ok(
      windows.every((w) => w.correlation > 0.97),
      JSON.stringify(windows),
    )
    return {
      markerLabels,
      starts,
      pixels: expected.length / 4,
      backup: true,
      worst,
      frames: master.length / block,
      windows,
    }
  },
  ['public/demo/15708456.mp4', 'public/demo/Altitude.m4a'],
)
