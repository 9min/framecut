import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
const dir = '.loop/evidence/' + (process.env.RUN || 'local')
mkdirSync(dir, { recursive: true })
const file = dir + '/interview.mp4'
execFileSync('ffmpeg', [
  '-y',
  '-v',
  'error',
  '-i',
  '.loop/media/A.mp4',
  '-f',
  'lavfi',
  '-i',
  'aevalsrc=0.25*sin(2*PI*440*t)|0.055*sin(2*PI*880*t):c=stereo:s=48000:d=4',
  '-map',
  '0:v',
  '-map',
  '1:a',
  '-t',
  '4',
  '-c:v',
  'libx264',
  '-preset',
  'ultrafast',
  '-vf',
  'scale=640:360',
  '-c:a',
  'aac',
  '-b:a',
  '192k',
  file,
])
function inspect(path) {
  const data = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', path, '-ar', '48000', '-ac', '2', '-f', 'f32le', 'pipe:1'],
    { maxBuffer: 4000000 },
  )
  const pcm = new Float32Array(data.buffer, data.byteOffset, data.byteLength / 4)
  const signal = (channel, freq) => {
    let sin = 0,
      cos = 0
    for (let i = 24000; i < 72000; i++) {
      const a = (2 * Math.PI * i * freq) / 48000,
        n = pcm[i * 2 + channel]
      sin += n * Math.sin(a)
      cos += n * Math.cos(a)
    }
    return Math.hypot(cos, sin) / 24000
  }
  return [0, 1].map((ch) => [signal(ch, 440), signal(ch, 880)])
}

export { inspect, file, dir }
