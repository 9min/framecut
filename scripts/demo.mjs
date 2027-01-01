import { execFileSync } from 'node:child_process'
import { writeFileSync, existsSync, mkdirSync, statSync } from 'node:fs'
const shots = [15708456, 4087304, 16290365, 15448879, 9974249, 5688784]
mkdirSync('public/demo', { recursive: true })
mkdirSync('.loop/media', { recursive: true })
const fps = [24, 24, 30, 24, 30, 25]
const ff = (args, data) =>
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { input: data })
for (const id of shots) {
  const output = 'public/demo/' + id
  if (!existsSync(output + '.mp4') && !existsSync('.loop/media/' + id + '.mp4')) {
    const uri =
      'https://videos.pexels.com/video-files/' +
      id +
      '/' +
      id +
      '-hd_1920_1080_' +
      fps[shots.indexOf(id)] +
      'fps.mp4'
    const data = await fetch(uri)
    if (!data.ok) throw Error('원본을 다운로드할 수 없습니다. ASSETS.md를 참고하세요. ' + id)
    writeFileSync('.loop/media/' + id + '.mp4', new Uint8Array(await data.arrayBuffer()))
  }
  if (!existsSync(output + '.mp4'))
    ff([
      '-ss',
      '0.3',
      '-i',
      '.loop/media/' + id + '.mp4',
      '-an',
      '-t',
      '8',
      '-vf',
      'fps=30,scale=1280:720,eq=contrast=1.08:saturation=1.22,colorbalance=bs=0.035:gm=0.016:rh=0.042',
      '-g',
      '30',
      '-c:v',
      'libx264',
      '-preset',
      'fast',
      '-crf',
      '20',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      output + '.mp4',
    ])
  ff([
    '-ss',
    '1.45',
    '-i',
    output + '.mp4',
    '-vf',
    'scale=512:-2',
    '-frames:v',
    '1',
    '-q:v',
    '3',
    output + '.jpg',
  ])
  ff([
    '-i',
    output + '.mp4',
    '-vf',
    'fps=1,scale=144:81,tile=8x1',
    '-frames:v',
    '1',
    '-q:v',
    '4',
    output + '-strip.jpg',
  ])
}
const sr = 48000,
  length = 32,
  wave = new Float32Array(sr * length * 2)
const notes = [
  [50, 57, 62, 66, 69, 76],
  [45, 52, 57, 61, 64, 71],
  [47, 54, 59, 62, 66, 73],
  [43, 50, 55, 59, 62, 69],
]
function tone(start, pitch, amount, tail, attack, pan) {
  const f = 440 * 2 ** ((pitch - 69) / 12),
    n = Math.round(start * sr)
  for (let j = 0; j < sr * tail * 5 && n + j < sr * length; j++) {
    const t = j / sr,
      phase = 2 * Math.PI * f * t
    const v =
      amount *
      (1 - Math.exp(-t / attack)) *
      Math.exp(-t / tail) *
      (Math.sin(phase) + 0.32 * Math.sin(phase * 2.003) + 0.14 * Math.sin(phase * 3.01) * Math.exp(-3 * t))
    wave[(n + j) * 2] += v * (1 - pan)
    wave[(n + j) * 2 + 1] += v * (1 + pan)
  }
}
for (let k = 0; k < 16; k++) {
  const ns = notes[k % 4]
  for (let i = 0; i < 4; i++) tone(k * 2, ns[i], 0.078, 1.1, 0.3, i * 0.14 - 0.24)
  for (let j = 0; j < 8; j++) {
    const pitch = ns[[2, 3, 4, 3, 5, 4, 3, 4][j]]
    const v = [0.16, 0.04, 0.07, 0.05, 0.12, 0.045, 0.09, 0.04][j]
    tone(k * 2 + j * 0.25, pitch, v, 0.28, 0.006, Math.sin(j) * 0.4)
    tone(k * 2 + j * 0.25 + 0.375, pitch, v * 0.2, 0.43, 0.02, -Math.sin(j) * 0.5)
  }
}
for (let i = 0; i < wave.length; i++) wave[i] *= Math.min(1, (wave.length - i) / (sr * 3))
ff(
  [
    '-f',
    'f32le',
    '-ar',
    '48000',
    '-ac',
    '2',
    '-i',
    'pipe:0',
    '-c:a',
    'aac',
    '-b:a',
    '160k',
    'public/demo/Altitude.m4a',
  ],
  Buffer.from(wave.buffer),
)
const peaks = Array.from({ length: 800 }, (_, i) => {
  let p = 0
  for (let j = i * 3840; j < (i + 1) * 3840; j++) p = Math.max(p, Math.abs(wave[j]))
  return Math.round(p * 255)
})
writeFileSync('src/peaks.json', JSON.stringify(peaks))

const paths = [...shots.map((id) => '/demo/' + id + '.mp4'), '/demo/Altitude.m4a']
writeFileSync(
  'src/demo-sizes.json',
  JSON.stringify(Object.fromEntries(paths.map((p) => [p, statSync('public' + p).size])), null, 2) + '\n',
)
