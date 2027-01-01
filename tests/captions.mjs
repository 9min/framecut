import { chromium } from 'playwright'
import { mkdirSync, readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { parseCaptions } from '../src/captions.ts'
const path = '.loop/evidence/' + (process.env.RUN || '009')
mkdirSync(path, { recursive: true })
const b = await chromium.launch({ channel: 'chrome' })
try {
  const p = await b.newPage()
  p.setDefaultTimeout(6000)
  const btn = (name) => p.getByRole('button', { name, exact: true })
  await p.addInitScript(() => {
    const read = File.prototype.text
    File.prototype.text = async function () {
      if (this.name.endsWith('.srt')) await new Promise((r) => setTimeout(r, 300))
      return read.call(this)
    }
  })
  await p.goto('http://127.0.0.1:5180')
  await btn('텍스트').click()
  await p.getByLabel('자막 파일').setInputFiles({
    name: '안녕.srt',
    mimeType: 'text/plain',
    buffer: Buffer.from('1\n00:00:01,000 --> 00:00:03,000\n산에 오르면\n바람이 분다'),
  })
  await p.locator('.cues button').first().click()
  await p.waitForSelector('canvas[data-frame="30"]')
  assert.equal(await p.locator('.cues button').count(), 3)
  const search = p.getByLabel('자막 검색')
  await search.fill('구름')
  assert.equal(await p.locator('.cues button').count(), 1)
  await p.locator('.cues button').click()
  await p.waitForSelector('canvas[data-frame="575"]')
  await search.fill('바람')
  await p.locator('.cues button').click()
  await p.waitForSelector('canvas[data-frame="30"]')
  await p.screenshot({ path: path + '/subtitles.png' })
  const dl = p.waitForEvent('download')
  await btn('VTT 저장').click()
  await (await dl).saveAs(path + '/export.vtt')
  const result = parseCaptions(readFileSync(path + '/export.vtt', 'utf8'))
  assert.equal(result.length, 3)
  assert.equal(result[0].text, '산에 오르면\n바람이 분다')
  console.log('PASS · SRT → WebVTT')
} finally {
  await b.close()
}
