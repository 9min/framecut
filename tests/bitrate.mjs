import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { project } from './edit-kit.mjs'

await project(
  'bitrate',
  async ({ page, key, btn, click, shot, folder }) => {
    await key('t')
    await page.locator('.T1 .clip').first().waitFor()
    const picker = page.getByLabel('H.264 품질')
    const value = page.getByLabel('영상 목표 비트레이트')
    const estimate = page.locator('.export-options > div').filter({ hasText: '예상 용량' }).locator('span')
    const rate = page.getByLabel('출력 프레임 속도')
    const size = page.getByLabel('해상도', { exact: true })
    const open = async () => {
      await click('내보내기')
      await size.selectOption('720')
      assert.equal(await picker.inputValue(), 'auto')
      assert.equal(await estimate.textContent(), '약 6.2 MB')
    }
    const save = async (mbps, batch) => {
      const label = batch ? 'ZIP으로 저장 · 영상 1개' : 'MP4로 저장'
      const b = await btn(label).boundingBox()
      assert.ok(b && b.y >= 0 && b.y + b.height <= page.viewportSize().height, JSON.stringify(b))
      const file = folder + '/bitrate-' + mbps + '.mp4'
      const dl = page.waitForEvent('download', { timeout: 45000 })
      await click(label)
      const result = await dl
      assert.ok(result.suggestedFilename().includes('_' + mbps + 'Mbps'))
      if (batch) {
        await result.saveAs(file + '.zip')
        const bundle = unzipSync(readFileSync(file + '.zip'))
        const video = Object.keys(bundle).filter((k) => k.endsWith('.mp4'))
        assert.equal(video.length, 1)
        writeFileSync(file, bundle[video[0]])
      } else await result.saveAs(file)
      await page.locator('dialog').waitFor({ state: 'hidden' })
      const stream = JSON.parse(
        execFileSync('ffprobe', [
          '-v',
          'error',
          '-select_streams',
          'v:0',
          '-show_entries',
          'stream=width,height,nb_frames,duration,avg_frame_rate,bit_rate,codec_name',
          '-of',
          'json',
          file,
        ]),
      ).streams[0]
      assert.equal(stream.codec_name, 'h264')
      assert.equal(stream.width, 1280)
      assert.equal(stream.height, 720)
      assert.equal(+stream.nb_frames, 200)
      assert.equal(stream.avg_frame_rate, '25/1')
      assert.equal(+stream.duration, 8)
      const measured = Number(stream.bit_rate) / 1e6
      assert.ok(measured > 0 && measured < mbps * 1.65, JSON.stringify(stream))
      return { mbps, batch, measured, bytes: statSync(file).size, frames: +stream.nb_frames }
    }
    await open()
    await picker.selectOption('compact')
    assert.equal(await estimate.textContent(), '약 3.2 MB')
    await rate.selectOption('60')
    assert.equal(await estimate.textContent(), '약 4.7 MB')
    await size.selectOption('1080')
    await picker.selectOption('high')
    assert.equal(await estimate.textContent(), '약 27.2 MB')
    await picker.selectOption('custom')
    assert.equal(await value.inputValue(), '27')
    for (const invalid of ['', '0', '120.1', '3.14']) {
      await value.fill(invalid)
      assert.ok(await btn('MP4로 저장').isDisabled())
      assert.equal(await value.getAttribute('aria-invalid'), 'true')
      await page.locator('#bitrate-hint[role=alert]').waitFor()
      assert.equal(await estimate.textContent(), '—')
    }
    await click('WAV 오디오')
    assert.ok(await btn('WAV로 저장').isEnabled())
    assert.equal(await picker.count(), 0)
    await click('MP4 영상')
    await value.fill('8.2')
    await size.selectOption('720')
    await rate.selectOption('25')
    assert.equal(await estimate.textContent(), '약 8.4 MB')
    await shot()
    const large = await save(8.2, false)
    await open()
    await rate.selectOption('25')
    await picker.selectOption('custom')
    await value.fill('1.5')
    await page.getByLabel('영상의 자막').selectOption('batch')
    const clean = page.getByLabel('현재 자막 제외 · MP4')
    await clean.check()
    assert.equal(await estimate.textContent(), '약 3.4 MB')
    await clean.uncheck()
    assert.equal(await estimate.textContent(), '약 1.7 MB')
    for (const [width, height] of [
      [390, 540],
      [1280, 720],
    ]) {
      await page.setViewportSize({ width, height })
      const layout = await page.locator('.export-body').evaluate((el) => {
        el.scrollTop = el.scrollHeight
        const body = el.getBoundingClientRect()
        const buttons = el.nextElementSibling.getBoundingClientRect()
        return {
          overflow: el.scrollWidth - el.clientWidth,
          bodyEnd: body.bottom,
          actionStart: buttons.y,
          actionEnd: buttons.bottom,
          hintEnd: el.querySelector('.edition-list p').getBoundingClientRect().bottom,
        }
      })
      assert.ok(
        layout.bodyEnd <= layout.actionStart + 1 && layout.actionEnd <= height,
        JSON.stringify(layout),
      )
      assert.ok(layout.hintEnd <= layout.bodyEnd + 1 && layout.overflow <= 1, JSON.stringify(layout))
      await shot(width === 390 ? '-narrow' : '-small')
    }
    const small = await save(1.5, true)
    assert.ok(large.bytes > small.bytes * 2, JSON.stringify({ large, small }))
    return { large, small }
  },
  ['public/demo/16290365.mp4'],
)
