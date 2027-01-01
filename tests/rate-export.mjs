import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { project } from './edit-kit.mjs'
const source = '.loop/media/rate60.mp4'
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-y',
  '-i',
  '.loop/media/A.mp4',
  '-vf',
  'scale=960:540:flags=neighbor,settb=1/60000,setpts=N*1000,fps=60',
  '-t',
  '5',
  '-r',
  '60',
  '-c:v',
  'libx264',
  '-threads',
  '4',
  '-crf',
  '15',
  '-preset',
  'veryfast',
  '-g',
  '60',
  '-c:a',
  'copy',
  source,
])
const clock = {
  23.976: [24000, 1001],
  24: [24, 1],
  25: [25, 1],
  29.97: [30000, 1001],
  50: [50, 1],
  59.94: [60000, 1001],
}
function verify(path, fps, expected) {
  const [num, den] = clock[fps] || [fps, 1]
  const { streams, packets } = JSON.parse(
    execFileSync('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'stream=index,codec_name,nb_frames,width,height,avg_frame_rate,duration,start_time,time_base:packet=stream_index,pts,duration',
      '-of',
      'json',
      path,
    ]),
  )
  const video = streams.find((s) => s.codec_name === 'h264'),
    audio = streams.find((s) => s.codec_name === 'aac')
  assert.equal(+video.nb_frames, expected.length)
  assert.equal(video.avg_frame_rate, num + '/' + den)
  assert.ok(Math.abs(+video.duration - (expected.length * den) / num) < 0.00002)
  assert.equal(+video.start_time, 0)
  const [baseNum, baseDen] = video.time_base.split('/').map(Number)
  const frames = packets.filter((p) => p.stream_index === video.index).sort((a, b) => a.pts - b.pts)
  assert.equal(frames.length, expected.length)
  for (const [i, p] of frames.entries()) {
    assert.equal(p.pts * baseNum * num, i * den * baseDen, path + ' frame ' + i)
    assert.equal(p.duration * baseNum * num, den * baseDen, path + ' duration ' + i)
  }
  assert.ok(Math.abs(+audio.duration - +video.duration) < 0.05)
  const pixels = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', path, '-vf', 'scale=240:135:flags=area,format=gray', '-f', 'rawvideo', '-'],
    { maxBuffer: 16 * 1024 * 1024 },
  )
  const codes = Array.from({ length: pixels.length / 135 / 240 }, (_, f) => {
    let n = 0
    for (let b = 0; b < 10; b++)
      if (pixels[(135 * f + 10) * 240 + 10 + Math.round(b * 13.5)] > 128) n += 1 << b
    return n
  })
  assert.deepEqual(codes, expected)
  return { fps, frames: codes.length, first: codes[0], last: codes.at(-1), duration: +video.duration }
}
const ramp = (n, start = 0, step = 1) => Array.from({ length: n }, (_, i) => start + i * step)
function audio(path) {
  return execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', path, '-ar', '48000', '-af', 'pan=mono|c0=c0', '-f', 'f32le', '-'],
    { maxBuffer: 2 * 1024 * 1024 },
  )
}
await project(
  'rate-export',
  async ({ page, click, key, shot, jump, folder }) => {
    const fixture = verify(source, 60, ramp(300))
    const save = async (tag, fps, region = false, zip = false) => {
      await click('내보내기')
      const select = page.getByLabel('출력 프레임 속도')
      assert.equal(await select.inputValue(), '30')
      await select.selectOption(String(fps))
      await page.getByLabel('해상도', { exact: true }).selectOption('720')
      if (region) await page.getByLabel('내보내기 범위').selectOption('region')
      if (zip) await page.getByLabel('영상의 자막').selectOption('batch')
      if (tag === 'nested-25') {
        await page.getByText('00:00:02.920 · 73프레임', { exact: true }).waitFor()
        await page.getByText(/편집 구간 00:00:02.900 · 마지막 화면을 20.0ms/).waitFor()
        await shot('-25')
      }
      if (tag === 'nested') {
        await page.getByText('00:00:02.900 · 174프레임', { exact: true }).waitFor()
        assert.equal(
          await page.locator('.check-export').evaluate((el) => getComputedStyle(el).display),
          'flex',
        )
        await shot()
      }
      const pending = page.waitForEvent('download', { timeout: 40000 })
      await click(zip ? 'ZIP으로 저장 · 영상 1개' : 'MP4로 저장')
      const dl = await pending
      if (fps !== 30) assert.ok(dl.suggestedFilename().includes('_' + fps + 'fps'), dl.suggestedFilename())
      const path = folder + '/rate-' + tag + '.mp4'
      if (zip) {
        await dl.saveAs(path + '.zip')
        const bundle = unzipSync(readFileSync(path + '.zip'))
        const entry = Object.keys(bundle).find((k) => k.endsWith('.mp4'))
        assert.ok(entry)
        writeFileSync(path, bundle[entry])
      } else await dl.saveAs(path)
      await page.locator('dialog').waitFor({ state: 'hidden' })
      return path
    }
    await click('클립 rate60.mp4')
    if (!(await page.locator('.retime[open]').count())) await page.locator('.retime summary').click()
    await page.getByLabel('역재생', { exact: true }).check()
    await click('속도 적용')
    const reverse = verify(await save('reverse', 60), 60, ramp(300, 299, -1))
    const reversed25 = verify(
      await save('reverse25', 25),
      25,
      ramp(125).map((i) => 299 - Math.floor((i * 60) / 25)),
    )
    await click('실행 취소')
    await jump(49)
    await key('s')
    await page.locator('.V1 .clip').nth(1).waitFor()
    await key('Control+a')
    await click('시퀀스 중첩')
    await page.getByLabel('시퀀스 이름').fill('60p 현장')
    await click('중첩 만들기')
    await page.locator('.clip[data-sequence]').waitFor()
    await jump(11)
    await key('i')
    await jump(98)
    await key('o')
    const original = await save('default', 30, true)
    const standard = verify(original, 30, ramp(87, 22, 2))
    const film = await save('nested', 60, true)
    const nested = verify(film, 60, ramp(174, 22))
    const pcm = audio(film)
    assert.ok(audio(original).equals(pcm), 'AAC output changed with video frame rate')
    const rates = []
    for (const [label, [num, den]] of Object.entries(clock)) {
      const path = await save('nested-' + label, +label, true)
      const wanted = ramp(Math.ceil((87 * num) / (30 * den))).map(
        (i) => 22 + Math.floor((i * 60 * den) / num),
      )
      rates.push(verify(path, +label, wanted))
      assert.ok(audio(path).equals(pcm), 'AAC output changed at ' + label + 'fps')
    }
    const samples = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.length / 4)
    const offsets = [0, 1, 2].map((second) => {
      const center = Math.round((second + 0.525) * 48000) - 11 * 1600
      let energy = 0,
        sum = 0
      for (let i = center - 2400; i < center + 2400; i++) {
        const e = samples[i] ** 2
        sum += e * (i - center)
        energy += e
      }
      return sum / energy / 48
    })
    assert.ok(
      offsets.every((ms) => Math.abs(ms) < 0.2),
      JSON.stringify(offsets),
    )
    await key('t')
    await page.locator('.T1 .clip').first().waitFor()
    await jump(11)
    await key('i')
    await jump(98)
    await key('o')
    const batch = verify(await save('batch', 60, true, true), 60, ramp(174, 22))
    const zipFilm = verify(
      await save('fractional-batch', 23.976, true, true),
      23.976,
      ramp(70).map((i) => 22 + Math.floor((i * 60 * 1001) / 24000)),
    )
    return {
      fixture,
      reverse,
      reversed25,
      standard,
      nested,
      rates,
      batch,
      zipFilm,
      offsets,
      audioSamples: pcm.length / 4,
    }
  },
  [source],
)
