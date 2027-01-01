import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
const source = process.argv[2] || '.loop/evidence/001/engine.mp4'
const read = (input, args) =>
  execFileSync('ffmpeg', ['-v', 'error', '-i', input, ...args, 'pipe:1'], { maxBuffer: 64 * 1024 * 1024 })
const info = JSON.parse(
  execFileSync('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'stream=codec_name,width,height,nb_frames,duration,sample_rate,start_time',
    '-of',
    'json',
    source,
  ]),
)
const [v, a] = info.streams
assert.equal(+v.nb_frames, 540)
assert.equal(+v.duration, 18)
assert.equal(v.width, 1920)
assert.equal(v.height, 1080)
assert.equal(+a.sample_rate, 48000)
const pix = read(source, ['-vf', 'scale=240:135:flags=area,format=gray', '-f', 'rawvideo'])
const pulse = [],
  titles = [],
  errors = []
assert.equal(pix.length, 540 * 240 * 135)
for (let f = 0; f < 540; f++) {
  const at = (x, y) => pix[(f * 135 + y) * 240 + x]
  let code = 0
  for (let i = 0; i < 10; i++) if (at(10 + Math.round(i * 13.5), 10) > 128) code += 1 << i
  const expected = f < 90 ? f : f < 240 ? f + 60 : f - 240 + 512
  if (code !== expected) errors.push({ f, code, expected })
  if (at(215, 14) > 150) pulse.push(f)
  let white = 0
  for (let x = 63; x < 177; x++) for (let y = 111; y < 124; y++) if (at(x, y) > 149) white++
  if (white > 6) titles.push(f)
}
const pcm = (f) => {
  const b = read(f, ['-ar', '48000', '-af', 'pan=mono|c0=c0', '-f', 'f32le'])
  return new Float32Array(b.buffer, b.byteOffset, b.length / 4)
}
function clicks(input, len) {
  const x = pcm(input)
  const result = []
  for (let i = 0; i < len; i++) {
    const begin = 48000 * i
    let energy = 0,
      weighted = 0
    for (let j = 0; j < 48000; j++) {
      const e = x[j + begin] ** 2
      energy += e
      weighted += e * j
    }
    assert.ok(energy > 10, 'missing click ' + i)
    result.push({ center: weighted / energy + begin, energy })
  }
  return result
}
const out = clicks(source, 18),
  origB = clicks('.loop/media/B.mp4', 10)
const diff = out.map((o, i) => Math.round(((o.center - 1200 - pulse[i] * 1600) / 48) * 100) / 100)
const gain = origB.map((b, i) => Number((10 * Math.log10(out[i + 8].energy / b.energy)).toFixed(3)))
console.log(
  JSON.stringify(
    {
      ...info,
      framesChecked: 540,
      errors: errors.slice(0, 10),
      badFrames: errors.length,
      caption: [titles[0], titles.at(-1), titles.length],
      flash: pulse,
      clickOffsetMs: diff,
      gainDb: gain,
    },
    null,
    2,
  ),
)
assert.equal(errors.length, 0)
assert.deepEqual(
  titles,
  Array.from({ length: 60 }, (_, i) => i + 210),
)
assert.deepEqual(
  pulse,
  Array.from({ length: 18 }, (_, i) => i * 30 + 15),
)
assert.ok(gain.every((x) => Math.abs(x + 6) < 0.5))
assert.ok(diff.every((x) => Math.abs(x) <= 1000 / 30))
