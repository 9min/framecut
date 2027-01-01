import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { project } from './edit-kit.mjs'
import { sixtySource, watchNumbers } from './sixty-fixture.mjs'

const name = 'proxy-sixty-source.mp4'
await project(
  'proxy-rate',
  async ({ page, btn, click, key, jump, shot, total, folder }) => {
    page.setDefaultTimeout(12000)
    await total(5)
    await page.waitForSelector('.saved[title="저장됨"]')
    await click('프록시 관리')
    const manager = page.locator('.proxy-manager')
    const create = btn('1개 프록시 만들기')
    const estimate = manager.locator(':scope > small')
    const thirty = await estimate.innerText()
    assert.equal(await btn('프록시 30fps').getAttribute('aria-pressed'), 'true')
    await click('프록시 60fps')
    assert.equal(await btn('프록시 60fps').getAttribute('aria-pressed'), 'true')
    const sixty = await estimate.innerText()
    assert.notEqual(sixty, thirty)
    await shot('-setup')
    await create.click()
    await btn(name + ' 프록시 삭제').waitFor()
    const check = async (rate) => {
      const download = page.waitForEvent('download')
      const entries = await page.evaluate(async () => {
        const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('framecut-proxy-v1')
        const files = []
        for await (const handle of dir.values()) {
          const f = await handle.getFile()
          if (!f.size) continue
          files.push(f.name)
          const a = document.createElement('a')
          a.href = URL.createObjectURL(f)
          a.download = f.name
          a.click()
          setTimeout(() => URL.revokeObjectURL(a.href), 1000)
        }
        return files.length
      })
      assert.equal(entries, 1)
      const path = folder + '/proxy-rate-' + rate + '.mp4'
      await (await download).saveAs(path)
      const { streams } = JSON.parse(
        execFileSync('ffprobe', [
          '-v',
          'error',
          '-show_entries',
          'stream=width,height,r_frame_rate,nb_frames,codec_name',
          '-of',
          'json',
          path,
        ]),
      )
      assert.deepEqual(streams, [
        {
          width: 960,
          height: 540,
          codec_name: 'h264',
          r_frame_rate: rate + '/1',
          nb_frames: String(rate * 5),
        },
      ])
      const pixels = execFileSync('ffmpeg', [
        '-v',
        'error',
        '-i',
        path,
        '-vf',
        'scale=240:135:flags=area,crop=144:4:0:8,format=gray',
        '-f',
        'rawvideo',
        '-',
      ])
      assert.equal(pixels.length, 144 * 4 * rate * 5)
      for (let i = 0; i < rate * 5; i++) {
        let value = 0
        for (let bit = 0; bit < 10; bit++)
          if (pixels[i * 144 * 4 + 288 + 10 + Math.round(bit * 13.5)] > 128) value |= 1 << bit
        assert.equal(value, (i * 60) / rate)
      }
      return streams[0]
    }
    const high = await check(60)
    await page.addInitScript(() => {
      window.previewWidths = []
      const configure = VideoDecoder.prototype.configure
      VideoDecoder.prototype.configure = function (desc) {
        window.previewWidths.push(desc.codedWidth)
        return configure.call(this, desc)
      }
    })
    await page.reload()
    await btn('프록시 사용 중').waitFor()
    await click('프록시 관리')
    const rows = manager.locator('.proxy-rows')
    await rows.getByText(/원본 60 fps/).waitFor()
    await rows.getByText('사본 60 fps', { exact: true }).waitFor()
    await shot('-ready')
    await click('편집기로 돌아가기')
    await page.getByLabel('미리보기 해상도').selectOption('540')
    await jump(0)
    await key('Shift+p')
    await watchNumbers(page)
    await click('재생')
    await page.waitForFunction(() => window.__fcStats().drawn > 5)
    await btn('재생').waitFor()
    const result = await page.evaluate(() => {
      const { drawn, missed, maxGap, underruns, rate } = window.__fcStats()
      return {
        drawn,
        missed,
        maxGap,
        underruns,
        rate,
        widths: window.previewWidths,
        odd: window.seq.filter((x) => x.odd).length,
        wrong: window.seq.filter((x) => x.code !== 2 * x.f + x.odd).length,
      }
    })
    console.log(result)
    assert.ok(result.widths.includes(960))
    assert.ok(!result.widths.includes(1920))
    assert.equal(result.drawn + result.missed, 300)
    assert.ok(result.odd > 125)
    assert.equal(result.wrong, 0)
    assert.equal(result.underruns, 0)
    assert.equal(result.rate, 60)
    await click('프록시 관리')
    await click(name + ' 프록시 삭제')
    await create.waitFor()
    assert.equal(await btn('프록시 60fps').getAttribute('aria-pressed'), 'true')
    await click('프록시 30fps')
    await create.click()
    await btn(name + ' 프록시 삭제').waitFor()
    await rows.getByText(/원본 60 fps/).waitFor()
    await rows.getByText('사본 30 fps', { exact: true }).waitFor()
    const low = await check(30)
    await click('편집기로 돌아가기')
    await click('재생 상태')
    await page.getByText(/30fps 프록시가 있습니다/).waitFor()
    await click('재생 상태 닫기')
    await click(name + ' 미리보기')
    await click('프록시 삭제')
    await btn('프록시 만들기').waitFor()
    await click('닫기')
    await page.reload()
    await page.waitForSelector('canvas[data-frame]')
    assert.equal(await btn('프록시 사용 중').count(), 0)
    return { high, low, thirty, sixty, preview: result }
  },
  [sixtySource('proxy', true)],
)
