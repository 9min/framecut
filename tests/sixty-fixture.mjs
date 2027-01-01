import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
export function sixtySource(tag, hd = false, tenSecondsFrom) {
  const folder = '.loop/evidence/' + (process.env.RUN || 'local')
  mkdirSync(folder, { recursive: true })
  const file = folder + '/' + tag + '-sixty-source.mp4'
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    ...(tenSecondsFrom ? ['-stream_loop', '1'] : []),
    '-i',
    '.loop/media/' + (tenSecondsFrom || 'A') + '.mp4',
    '-vf',
    (hd ? '' : 'scale=960:540:flags=neighbor,') + 'settb=1/60000,setpts=N*1000,fps=60',
    '-t',
    tenSecondsFrom ? '10' : '5',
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
    file,
  ])
  return file
}
export async function watchNumbers(page) {
  await page.evaluate(() => {
    const canvas = document.querySelector('.stage canvas')
    const ctx = canvas.getContext('2d')
    window.seq = []
    new MutationObserver(() => {
      const f = Number(canvas.dataset.frame)
      if (!Number.isFinite(f)) return
      const odd = Number(canvas.dataset.half || 0)
      const l = ctx.getImageData(
        0,
        Math.floor((canvas.height * 10) / 135),
        Math.ceil(0.6 * canvas.width),
        1,
      ).data
      let code = 0
      for (let i = 0; i < 10; i++)
        if (l[4 * Math.floor(((10 + 13.5 * i) * canvas.width) / 240) + 1] > 128) code += 1 << i
      window.seq.push({ f, odd, code })
    }).observe(canvas, { attributes: true, attributeFilter: ['data-frame', 'data-half'] })
  })
}
