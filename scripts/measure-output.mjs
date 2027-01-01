import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'

// Use a decoder and meter independent of the editor's WebCodecs pipeline.
export function referenceLoudness(path) {
  const output = spawnSync(
    'ffmpeg',
    [
      '-hide_banner',
      '-nostats',
      '-i',
      path,
      '-vn',
      '-af',
      'ebur128=peak=true:framelog=verbose',
      '-f',
      'null',
      '-',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  )
  assert.equal(output.status, 0, output.stderr?.toString())
  const report = output.stderr.toString()
  return {
    integrated: Number(report.match(/\bI:\s*(-?[\d.]+) LUFS/)[1]),
    peak: Number(report.match(/Peak:\s*(-?[\d.]+) dBFS/)[1]),
  }
}
