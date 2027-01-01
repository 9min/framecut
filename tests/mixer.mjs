import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { project } from './edit-kit.mjs'
function energy(file, skip = 0, mono = false) {
  const raw = execFileSync('ffmpeg', [
    '-v',
    'error',
    '-i',
    file,
    '-ss',
    String(skip),
    '-t',
    '2',
    ...(mono ? ['-af', 'pan=stereo|c0=c0|c1=c0'] : []),
    '-ac',
    '2',
    '-ar',
    '48000',
    '-f',
    'f32le',
    'pipe:1',
  ])
  const x = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4)
  assert.equal(x.length, 192000)
  const out = [0, 0]
  for (let i = 0; i < x.length; i++) out[i % 2] += x[i] ** 2
  return out
}
await project(
  'mixer',
  async ({ page, folder, click, input, key, jump, render, shot }) => {
    const download = async (fmt, label) => {
      await click('내보내기')
      await click(label)
      if (fmt === 'WAV') await page.getByLabel('내보내기 범위').selectOption('region')
      const dl = page.waitForEvent('download')
      await click(fmt + '로 저장')
      const dest = folder + '/mixer.' + fmt.toLowerCase()
      await (await dl).saveAs(dest)
      return dest
    }
    await jump(0)
    await click('오디오 트랙 믹서')
    await input('V1 게인 값', -4)
    await input('마스터 게인 값', -2)
    await input('V1 밸런스 값', -100)
    await click('V1 솔로')
    await click('믹서 재생')
    await page.waitForFunction(() => document.querySelector('.meters.large b')?.textContent.match(/\d/))
    await shot('-board')
    await click('믹서 정지')
    await click('닫기')
    await jump(30)
    await key('i')
    await jump(90)
    await key('o')
    const source = energy('.loop/media/A.mp4', 1, true)
    const file = await download('WAV', 'WAV 오디오')
    const info = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', file]))
      .streams[0]
    assert.equal(info.codec_name, 'pcm_s24le')
    assert.equal(+info.duration, 2)
    assert.equal(info.channels, 2)
    assert.equal(+info.sample_rate, 48000)
    const wav = energy(file)
    const png = await download('PNG', 'PNG 현재 프레임')
    const pix = execFileSync('ffmpeg', [
      '-v',
      'error',
      '-i',
      png,
      '-vf',
      'scale=240:135:flags=area,format=gray',
      '-f',
      'rawvideo',
      'pipe:1',
    ])
    let code = 0
    for (let i = 0; i < 10; i++) if (pix[10 * 240 + 10 + Math.round(i * 13.5)] > 128) code += 1 << i
    assert.equal(code, 90)
    const { output } = await render()
    const aac = energy(output, 1)
    const deltas = [wav, aac].map((e) => 10 * Math.log10(e[0] / source[0]))
    assert.ok(
      deltas.every((d) => Math.abs(d + 6) < 0.25),
      JSON.stringify(deltas),
    )
    assert.ok(wav[1] === 0 && aac[1] < 1e-5, JSON.stringify({ wav, aac }))
    return {
      png: code,
      format: info.codec_name,
      samples: info.duration_ts,
      wavDb: deltas[0],
      aacDb: deltas[1],
      right: [wav[1], aac[1]],
    }
  },
  ['A'],
)
