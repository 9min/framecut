import { Zip, ZipPassThrough } from 'fflate'
import type { Project, Range } from './model.ts'
import {
  checkBundleSize,
  checkEditions,
  edition,
  perVideoLimit,
  videoSize,
  zipLimit,
  type Edition,
  type FrameRate,
} from './language-delivery.ts'

// Already compressed MP4 files go directly into the archive. Do not run one encoder per track in parallel.
export async function languageZip(
  p: Project,
  span: Range,
  size: number,
  tracks: Edition[],
  encode: (project: Project, lane: Edition, index: number) => Promise<ArrayBuffer>,
  handle?: FileSystemFileHandle,
  fps: FrameRate = 30,
  bitrateMbps?: number,
) {
  checkEditions(p, span, tracks)
  checkBundleSize(videoSize(span.b - span.a, size, fps, bitrateMbps), tracks.length, !!handle)
  const plans = tracks.map((lane) => edition(p, span, lane))
  const parts: Blob[] = []
  const target = await handle?.createWritable()
  let bytes = 0
  let complete = false
  const pending: Uint8Array<ArrayBuffer>[] = []
  const archive = new Zip((err, data, final) => {
    if (err) throw err
    bytes += data.length
    if (bytes > zipLimit || (!target && bytes > perVideoLimit))
      throw Error('실제 ZIP이 한도를 넘었습니다. 구간이나 트랙 수를 줄이세요.')
    pending.push(data)
    complete = final
  })
  async function flush() {
    if (target) {
      const chunk = 4 * 1024 * 1024
      for (const part of pending) {
        for (let at = 0; at < part.length; at += chunk) await target.write(part.subarray(at, at + chunk))
      }
    } else parts.push(new Blob(pending))
    pending.length = 0
  }
  function add(name: string, data: Uint8Array) {
    const entry = new ZipPassThrough(name)
    archive.add(entry)
    entry.push(data, true)
  }
  try {
    const encoder = new TextEncoder()
    for (const [index, plan] of plans.entries()) {
      const buffer = await encode(plan.project, tracks[index], index)
      if (!buffer.byteLength || buffer.byteLength > perVideoLimit)
        throw Error('일괄 출력의 영상 하나가 비었거나 512MiB를 넘었습니다.')
      add(plan.name + '.mp4', new Uint8Array(buffer))
      for (const file of plan.subtitles) add(file.name, encoder.encode(file.text))
      await flush()
    }
    archive.end()
    if (!complete) throw Error('ZIP 파일을 완성하지 못했습니다.')
    await flush()
    if (target) {
      await target.close()
      return { saved: true }
    }
    return { file: new Blob(parts, { type: 'application/zip' }) }
  } catch (error) {
    archive.terminate()
    await target?.abort().catch(() => {})
    throw error
  }
}
