import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'

// Moving, non-periodic target with a hard outline and a high-frequency interior.
// The known center is independent of the editor, its video reader and its timeline.
export const center = (f) => [120 + 3 * f, 180 + Math.round(29 * Math.sin((f * Math.PI) / 60))]
export function movingTarget(name, disappear = Infinity) {
  const folder = '.loop/evidence/' + (process.env.RUN || 'local')
  mkdirSync(folder, { recursive: true })
  const file = folder + '/' + name + '-source.mp4'
  const width = 640,
    height = 360,
    count = 120
  const raw = Buffer.alloc(width * height * count, 52)
  for (let f = 0; f < count; f++) {
    const [x, y] = center(f)
    const frame = f * width * height
    for (let v = 24; v < height; v += 65) raw.fill(77, frame + v * width, frame + (v + 1) * width)
    if (f >= disappear) continue
    for (let b = 0; b < 72; b++)
      for (let a = 0; a < 80; a++) {
        const key = (Math.floor(a / 4) + 21 * Math.floor(b / 4)) * 7919
        const light = Math.sin(key * 21.37) * 997
        const border = a < 3 || a >= 77 || b < 3 || b >= 69
        raw[frame + (y + b - 36) * width + x + a - 40] = border ? 233 : light > 0 ? 220 : 15
      }
  }
  execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-y',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'gray',
      '-s',
      '640x360',
      '-r',
      '30',
      '-i',
      '-',
      '-pix_fmt',
      'yuv420p',
      '-c:v',
      'libx264',
      '-threads',
      '2',
      '-preset',
      'fast',
      '-crf',
      '12',
      file,
    ],
    { input: raw },
  )
  return file
}

export function sampleFrames(file) {
  return execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', file, '-vf', 'scale=640:360:flags=area,format=gray', '-f', 'rawvideo', '-'],
    { maxBuffer: 32 * 1024 * 1024 },
  )
}
export function detail(pixels, f) {
  const [x, y] = center(f)
  let sum = 0
  for (let j = -24; j < 24; j++)
    for (let i = -27; i < 27; i++) {
      const k = (f * 360 + y + j) * 640 + x + i
      sum += Math.abs(pixels[k + 1] - pixels[k]) + Math.abs(pixels[k + 640] - pixels[k])
    }
  return sum / (48 * 54)
}
