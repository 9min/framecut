import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { project } from './edit-kit.mjs'
import { parseCaptions } from '../src/captions.ts'

await project(
  'languages',
  async ({ page, click, jump, render, folder, shot }) => {
    const selector = page.getByLabel('편집·저장할 자막 트랙')
    const cues = page.locator('.cues button')
    const add = async (name, text) =>
      page.getByLabel('자막 파일', { exact: true }).setInputFiles({
        name,
        mimeType: 'text/plain',
        buffer: Buffer.from(text),
      })
    const save = async (fmt, track) => {
      const dl = page.waitForEvent('download')
      await click(fmt.toUpperCase() + ' 저장')
      const file = await dl
      assert.ok(file.suggestedFilename().endsWith('.' + track + '.' + fmt))
      const path = folder + '/languages-' + track + '.' + fmt
      await file.saveAs(path)
      return parseCaptions(readFileSync(path, 'utf8')).map((c) => [c.start, c.len, c.text])
    }
    await click('텍스트')
    await add(
      '한국어.srt',
      '1\n00:00:01,000 --> 00:00:03,000\n첫 번째 장면\n\n2\n00:00:04,000 --> 00:00:06,000\n두 번째 장면',
    )
    await cues.nth(1).waitFor()
    await click('자막 트랙 복제 후 사본만 표시')
    await page.locator('.T2 .clip').nth(1).waitFor()
    assert.equal(await selector.inputValue(), 'T2')
    const box = page.getByLabel('자막 내용', { exact: true })
    for (const [i, text] of ['The first scene', 'A second scene'].entries()) {
      await cues.nth(i).click()
      await box.fill(text)
      await box.blur()
    }
    await click('라벨 자막 스타일')
    await click('T2 자막에만 스타일과 크기 적용')
    assert.deepEqual(await save('srt', 'T2'), [
      [30, 60, 'The first scene'],
      [120, 60, 'A second scene'],
    ])
    await click('빈 자막 트랙 추가')
    assert.equal(await selector.inputValue(), 'T3')
    await add('프랑스어.vtt', 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nPremière scène')
    await cues.getByText('Première scène').first().waitFor()
    assert.deepEqual(await save('srt', 'T3'), [[30, 60, 'Première scène']])
    await click('실행 취소')
    await click('실행 취소')
    assert.equal(await selector.inputValue(), 'T2')
    await selector.selectOption('T1')
    assert.deepEqual(await save('vtt', 'T1'), [
      [30, 60, '첫 번째 장면'],
      [120, 60, '두 번째 장면'],
    ])
    await page.locator('.saved[title="저장됨"]').waitFor()
    await page.reload()
    await page.locator('.T2 .clip').nth(1).waitFor()
    await click('텍스트')
    assert.equal(await selector.inputValue(), 'T1')
    assert.match(await page.locator('.caption-scope').innerText(), /화면 T2$/)
    await jump(45)
    await shot()
    const { output, codes } = await render()
    assert.deepEqual(
      codes,
      Array.from({ length: 300 }, (_, i) => i),
    )
    // Check each frame in an independent decoder. A cyan caption box appears
    // on the English track only. The Korean track has unboxed white text.
    const pixels = execFileSync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-i',
        output,
        '-vf',
        'scale=320:180:flags=area,crop=200:42:60:134,format=rgb24',
        '-f',
        'rawvideo',
        'pipe:1',
      ],
      { maxBuffer: 12 * 1024 * 1024 },
    )
    const marked = []
    for (let f = 0; f < 300; f++) {
      let n = 0
      for (let j = f * 200 * 42 * 3; j < (f + 1) * 200 * 42 * 3; j += 3)
        if (
          Math.abs(pixels[j] - 128) < 12 &&
          Math.abs(pixels[j + 1] - 235) < 12 &&
          Math.abs(pixels[j + 2] - 208) < 12
        )
          n++
      if (n > 100) marked.push(f)
    }
    assert.deepEqual(
      marked,
      codes.filter((f) => (f >= 30 && f < 90) || (f >= 120 && f < 180)),
    )
    await click('T1 자막만 표시')
    const { output: ko, codes: original } = await render('-ko')
    assert.deepEqual(original, codes)
    const white = execFileSync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-i',
        ko,
        '-vf',
        'scale=320:180:flags=area,crop=200:42:60:134,format=gray',
        '-f',
        'rawvideo',
        'pipe:1',
      ],
      { maxBuffer: 4 * 1024 * 1024 },
    )
    const kor = codes.filter((f) => white.subarray(f * 8400, (f + 1) * 8400).some((v) => v > 205))
    assert.deepEqual(kor, marked)
    return {
      frames: codes.length,
      english: marked.length,
      korean: kor.length,
      sidecar: ['T1.vtt', 'T2.srt', 'T3.srt'],
      restored: true,
    }
  },
  ['A'],
)
