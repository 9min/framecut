import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { unzipSync, strFromU8 } from 'fflate'
import { project } from './edit-kit.mjs'
import { parseCaptions } from '../src/captions.ts'

await project(
  'editions',
  async ({ page, click, btn, folder, shot }) => {
    let downloads = 0
    page.on('download', () => downloads++)
    await click('텍스트')
    await page.getByLabel('자막 파일', { exact: true }).setInputFiles({
      name: '한국어.srt',
      mimeType: 'text/plain',
      buffer: Buffer.from(
        '1\n00:00:01,000 --> 00:00:03,000\n첫 번째 장면\n\n2\n00:00:04,000 --> 00:00:06,000\n두 번째 장면',
      ),
    })
    const cues = page.locator('.cues button')
    await cues.nth(1).waitFor()
    await click('자막 트랙 복제 후 사본만 표시')
    const box = page.getByLabel('자막 내용', { exact: true })
    for (const [i, text] of ['First scene', 'Second scene'].entries()) {
      await cues.nth(i).click()
      await box.fill(text)
      await box.blur()
    }
    await click('라벨 자막 스타일')
    await click('T2 자막에만 스타일과 크기 적용')
    await page.locator('.saved[title="저장됨"]').waitFor()
    await click('편집 명령')
    const run = async (text) => {
      await page.getByLabel('편집 지시').fill(text)
      await click('변경 미리보기')
      await click('화면 조작 실행')
    }
    await run('2초부터 5초까지 구간 설정')
    await run('구간 언어별 MP4 일괄 내보내기')
    const format = page.getByLabel('영상의 자막')
    assert.equal(await format.inputValue(), 'batch')
    assert.equal(await page.getByLabel('내보내기 범위').inputValue(), 'region')
    const t1 = page.getByLabel('T1 출력'),
      t2 = page.getByLabel('T2 출력')
    assert.ok((await t1.isChecked()) && (await t2.isChecked()))
    await t1.uncheck()
    await t2.uncheck()
    assert.ok(await btn('ZIP으로 저장 · 영상 0개').isDisabled())
    await t1.check()
    await t2.check()
    await page.getByLabel('현재 자막 제외 · MP4').check()
    const save = 'ZIP으로 저장 · 영상 3개'
    await shot()
    await page.setViewportSize({ width: 1280, height: 720 })
    const bounds = await btn(save).boundingBox()
    assert.ok(bounds && bounds.y + bounds.height <= 720)
    await shot('-compact')
    await click(save)
    await page.waitForFunction(() => document.querySelector('dialog progress')?.value > 0)
    await page.getByRole('button', { name: /내보내기 취소/ }).click()
    await btn(save).waitFor()
    assert.equal(downloads, 0)
    const dl = page.waitForEvent('download', { timeout: 60000 })
    await click(save)
    const file = await dl
    assert.ok(file.suggestedFilename().endsWith('_60-150_자막별.zip'))
    const zipPath = folder + '/editions.zip'
    await file.saveAs(zipPath)
    await page.locator('dialog').waitFor({ state: 'hidden' })
    assert.equal(downloads, 1)
    assert.equal(await page.locator('.T1 .clip.muted').count(), 2)
    assert.equal(await page.locator('.T2 .clip:not(.muted)').count(), 2)
    const files = unzipSync(readFileSync(zipPath))
    const list = Object.keys(files)
    assert.equal(list.length, 7)
    const expected = Array.from({ length: 90 }, (_, i) => i).filter((i) => i < 30 || i >= 60)
    let audio
    const result = {}
    for (const [track, text] of [
      ['T1', ['첫 번째 장면', '두 번째 장면']],
      ['T2', ['First scene', 'Second scene']],
      ['Clean', []],
    ]) {
      const name = list.find((n) => n.startsWith(track) && n.endsWith('.mp4'))
      assert.ok(name)
      for (const ext of text.length ? ['srt', 'vtt'] : []) {
        const raw = strFromU8(files[name.slice(0, -3) + ext])
        assert.deepEqual(
          parseCaptions(raw).map((c) => [c.start, c.len, c.text]),
          [
            [0, 30, text[0]],
            [60, 30, text[1]],
          ],
        )
      }
      const path = folder + '/editions-' + track + '.mp4'
      writeFileSync(path, files[name])
      const extract = (args, fmt) =>
        execFileSync('ffmpeg', ['-v', 'error', '-i', path, ...args, '-f', fmt, 'pipe:1'], {
          maxBuffer: 16 * 1024 * 1024,
        })
      const pcm = extract(['-vn', '-ac', '1', '-ar', '48000'], 's16le')
      assert.ok(pcm.length >= 3 * 48000 * 2)
      if (audio) assert.ok(pcm.equals(audio))
      audio = pcm
      const pixels = extract(['-vf', 'scale=320:180:flags=area,crop=200:42:60:134,format=rgb24'], 'rawvideo')
      assert.equal(pixels.length, 90 * 8400 * 3)
      const cyan = [],
        white = []
      for (let f = 0; f < 90; f++) {
        let count = 0,
          light = 0
        for (let j = f * 25200; j < (f + 1) * 25200; j += 3) {
          const r = pixels[j],
            g = pixels[j + 1],
            b = pixels[j + 2]
          if (Math.abs(r - 128) < 12 && Math.abs(g - 235) < 12 && Math.abs(b - 208) < 12) count++
          if (r > 205 && g > 205 && b > 205) light++
        }
        if (count > 100) cyan.push(f)
        if (light > 0) white.push(f)
      }
      assert.deepEqual(cyan, track === 'T2' ? expected : [])
      assert.deepEqual(white, track === 'T1' ? expected : [])
      result[track] = { frames: 90, cyan: cyan.length, white: white.length }
    }
    // Exercise a genuine browser filesystem handle with a local, automated file picker.
    await page.evaluate(() => {
      window.showSaveFilePicker = async ({ suggestedName }) => {
        const root = await navigator.storage.getDirectory()
        window.editionFile = await root.getFileHandle(suggestedName, { create: true })
        return window.editionFile
      }
    })
    await click('내보내기')
    assert.equal(await format.inputValue(), 'screen')
    await format.selectOption('batch')
    await page.getByLabel('내보내기 범위').selectOption('region')
    await t1.uncheck()
    assert.ok(await btn('ZIP으로 저장 · 영상 1개').isEnabled())
    await click('폴더 지정 · 디스크에 바로 쓰기')
    await page.locator('dialog').waitFor({ state: 'hidden', timeout: 30000 })
    assert.equal(downloads, 1)
    const opfs = page.waitForEvent('download')
    await page.evaluate(async () => {
      const link = document.createElement('a')
      link.href = URL.createObjectURL(await window.editionFile.getFile())
      link.download = 'opfs.zip'
      link.click()
    })
    const second = folder + '/editions-direct.zip'
    await (await opfs).saveAs(second)
    const direct = Object.keys(unzipSync(readFileSync(second)))
    assert.deepEqual(
      direct,
      list.filter((n) => n.startsWith('T2')),
    )
    return { list, direct, files: result, samples: audio.length / 2 }
  },
  ['A'],
)
