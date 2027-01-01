import { type FrameRate, outputTiming, videoTicks, isBitrateMbps } from './output-rates.ts'
import { FPS, stop, type Project, type Range } from './model.ts'
import { layout, textRows, isText, type TextLane } from './tracks.ts'
import { serializeCaptions } from './captions.ts'

export type Edition = TextLane | 'clean'
export const perVideoLimit = 512 * 1024 * 1024
export const zipLimit = 0xffffffff

export function editions(p: Project, span: Range): TextLane[] {
  const active = new Set<TextLane>()
  for (const c of p.clips) {
    if (isText(c.lane) && !c.disabled && c.start < span.b && stop(c) > span.a) active.add(c.lane)
  }
  return textRows(layout(p)).filter((lane) => active.has(lane))
}

export function checkEditions(p: Project, span: Range, ids: Edition[]) {
  const available = editions(p, span)
  if (!ids.length) throw Error('저장할 자막 트랙을 선택하세요.')
  if (ids.length !== new Set(ids).size) throw Error('같은 자막 트랙을 두 번 선택할 수 없습니다.')
  for (const id of ids) {
    if (id !== 'clean' && !available.includes(id)) throw Error(id + '에 이 구간의 자막이 없습니다.')
  }
}

export type { FrameRate } from './output-rates.ts'
export function videoBitrate(size: number, fps: FrameRate = 30, bitrateMbps?: number) {
  if (bitrateMbps !== undefined) {
    if (!isBitrateMbps(bitrateMbps)) throw Error('영상 목표 비트레이트를 확인하세요.')
    return Math.round(bitrateMbps * 1_000_000)
  }
  return (size >= 2160 ? 40 : size >= 1080 ? 12 : 6) * (fps > 30 ? 1.5 : 1) * 1_000_000
}
export function videoSize(frames: number, size: number, fps: FrameRate = 30, bitrateMbps?: number) {
  const { ticks, count } = outputTiming(fps, frames)
  return (((count * ticks) / videoTicks) * videoBitrate(size, fps, bitrateMbps) + (frames / FPS) * 192000) / 8
}
export function checkBundleSize(bytes: number, count: number, direct: boolean) {
  if (bytes > perVideoLimit)
    throw Error('일괄 출력은 영상 하나당 예상 용량 512MiB 이하로 구간이나 해상도, 비트레이트를 줄이세요.')
  if (bytes * count > zipLimit) throw Error('ZIP 용량이 4GiB 미만이 되도록 트랙이나 구간을 줄이세요.')
  if (!direct && bytes * count > perVideoLimit)
    throw Error('합계가 512MiB를 넘으면 디스크에 바로 쓰거나 트랙을 줄이세요.')
}

// The active timeline owns its languages. A nested title remains part of the shot.
export function edition(p: Project, span: Range, lane: Edition) {
  const tracks = layout(p)
  const muted = { ...p.muted }
  for (const row of textRows(tracks)) muted[row] = row !== lane
  const project = { ...p, muted }
  if (lane === 'clean') return { project, name: 'Clean', subtitles: [] }
  const label = (tracks.names[lane] ?? '')
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}\p{N}_ -]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ')
  const name = lane + (label ? '_' + Array.from(label).slice(0, 40).join('').trim() : '')
  const cues = p.clips
    .filter((c) => c.lane === lane && !c.disabled && c.start < span.b && stop(c) > span.a)
    .map((c) => {
      const start = Math.max(c.start, span.a)
      return { ...c, start: start - span.a, len: Math.min(stop(c), span.b) - start }
    })
  const subtitles = (['srt', 'vtt'] as const).map((ext) => ({
    name: name + '.' + ext,
    text: serializeCaptions(cues, ext, lane),
  }))
  return { project, name, subtitles }
}
