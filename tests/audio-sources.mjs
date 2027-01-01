import { execFileSync } from 'node:child_process'
export const delta = 37
export const sources = ['A', 'B'].map((name, j) => {
  const samples = new Float32Array(480000)
  const pulses = [
    0.29, 0.44, 0.66, 1.37, 2.06, 2.38, 2.51, 3.94, 4.24, 4.41, 5.03, 5.8, 6.1, 6.36, 6.98, 7.52, 8.25,
  ]
  for (let i = 0; i < samples.length; i++) {
    const s = (i - j * delta * 1600) / 48000
    const gain = pulses.reduce(
      (acc, t, k) =>
        acc + (s >= t && s < t + 0.11 ? Math.sin(((s - t) / 0.11) * Math.PI) * (0.3 + 0.1 * (k % 5)) : 0),
      0,
    )
    samples[i] = gain * (j ? -0.29 : 1) * Math.sin(2 * Math.PI * 440 * s) + 0.001 * Math.sin(i * 1.512)
  }
  const file = '.loop/media/align-' + name + '.mp4'
  execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-y',
      '-i',
      '.loop/media/' + name + '.mp4',
      '-f',
      'f32le',
      '-ar',
      '48000',
      '-ac',
      '1',
      '-i',
      '-',
      '-map',
      '0:v',
      '-map',
      '1:a',
      '-c:v',
      'copy',
      '-c:a',
      'aac',
      file,
    ],
    { input: Buffer.from(samples.buffer) },
  )
  return file
})
