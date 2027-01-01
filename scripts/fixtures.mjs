import { createCanvas } from '@napi-rs/canvas'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, writeFileSync } from 'node:fs'
const dir = '.loop/media'
mkdirSync(dir, { recursive: true })
for (const letter of ['A', 'B']) {
  const a = letter === 'A',
    sound = new Float32Array(480000)
  for (let n = 0; n < sound.length; n++) {
    const offset = (n + 24000) % 48000
    if (offset < 2400)
      sound[n] =
        0.67 * Math.sin((2 * Math.PI * (a ? 700 : 1100) * n) / 48000) * Math.sin((Math.PI * offset) / 2400)
  }
  writeFileSync(dir + '/click.raw', Buffer.from(sound.buffer))
  const ff = spawn(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-f',
      'rawvideo',
      '-pixel_format',
      'rgba',
      '-s',
      '960x540',
      '-r',
      '30',
      '-i',
      'pipe:0',
      '-f',
      'f32le',
      '-ar',
      '48000',
      '-ac',
      '1',
      '-i',
      dir + '/click.raw',
      '-vf',
      'scale=1920:1080:flags=neighbor:out_color_matrix=bt709',
      '-colorspace',
      'bt709',
      '-color_primaries',
      'bt709',
      '-color_trc',
      'bt709',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-g',
      '30',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '160k',
      '-movflags',
      '+faststart',
      dir + '/' + letter + '.mp4',
    ],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  )
  const canvas = createCanvas(960, 540),
    c = canvas.getContext('2d')
  for (let i = 0; i < 300; i++) {
    c.fillStyle = a ? '#096574' : '#94372d'
    c.fillRect(0, 0, 960, 540)
    c.fillStyle = '#f8de93'
    c.fillRect((i * 7) % 890, 320, 70, 16)
    c.fillStyle = i % 30 === 15 ? 'white' : 'black'
    c.fillRect(804, 20, 120, 100)
    c.fillStyle = 'white'
    c.font = 'bold 80px Helvetica'
    c.fillText(letter + '   ' + String(i).padStart(3, '0'), 300, 252)
    for (let k = 0; k < 10; k++) {
      c.fillStyle = ((i + (a ? 0 : 512)) >> k) & 1 ? 'white' : 'black'
      c.fillRect(20 + 54 * k, 20, 48, 44)
    }
    if (!ff.stdin.write(Buffer.from(canvas.data()))) await once(ff.stdin, 'drain')
  }
  ff.stdin.end()
  if ((await once(ff, 'exit'))[0]) throw Error('ffmpeg')
  console.log('created', letter)
}
