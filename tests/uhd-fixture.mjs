import { existsSync, mkdirSync, renameSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
// Retain the visual frame numbers and the 48 kHz click track. These are
// synthetic long-GOP stress files, not footage from two actual cameras.
export function uhdSources() {
  mkdirSync('.loop/media', { recursive: true })
  return ['A', 'B'].map((id) => {
    const stem = 'UHD-' + id
    const dst = '.loop/media/' + stem + '.mp4'
    if (!existsSync(dst)) {
      const tmp = dst + '.part.mp4'
      execFileSync('ffmpeg', [
        '-v',
        'error',
        '-y',
        '-i',
        '.loop/media/' + id + '.mp4',
        '-t',
        '8',
        '-vf',
        'scale=3840:2160:flags=bilinear',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-threads',
        '6',
        '-crf',
        '19',
        '-g',
        '120',
        '-sc_threshold',
        '0',
        '-c:a',
        'copy',
        '-movflags',
        '+faststart',
        tmp,
      ])
      renameSync(tmp, dst)
    }
    return stem
  })
}
