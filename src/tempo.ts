import { FPS } from './primitives.ts'
import type { Range } from './model.ts'

export const beatSteps = [1, 2, 4, 8, 16] as const
export type Tempo = { bpm: number; beats: (typeof beatSteps)[number]; mark?: boolean; mergeTail?: boolean }
export function tempoPoints(span: Range, { bpm, beats, mergeTail = true }: Tempo) {
  if (!Number.isFinite(bpm) || bpm < 30 || bpm > 300 || !beatSteps.includes(beats))
    throw Error('30~300 BPM과 컷마다 사용할 박 수를 확인하세요.')
  const { a, b } = span
  if (![a, b].every(Number.isSafeInteger) || a < 0 || b <= a || b > FPS * 86400)
    throw Error('음악을 놓은 뒤 배치 범위를 지정하세요.')
  const period = (60 * FPS * beats) / bpm
  const points = [a]
  // Round absolute boundaries, never the previous duration. Otherwise the
  // last cut can drift several beats on a non-integral frame period.
  for (let i = 1; ; i++) {
    const f = a + Math.round(i * period)
    if (f >= b || (mergeTail && b - f < period / 2)) break
    if (points.length === 200)
      throw Error('배치 구간이 200개를 넘습니다. 컷당 박 수를 늘리거나 IN·OUT을 좁히세요.')
    points.push(f)
  }
  points.push(b)
  return points
}
export function tapTempo(prior: number[], now: number) {
  const last = prior.at(-1)
  if (!Number.isFinite(now)) throw Error('입력 시각을 확인하세요.')
  const taps =
    last === undefined || now - last > 2300 ? [now] : now - last < 165 ? prior : [...prior.slice(-8), now]
  if (taps.length < 3) return { taps }
  const intervals = taps
    .slice(1)
    .map((t, i) => t - taps[i])
    .sort((a, b) => a - b)
  const middle = intervals.length >= 4 ? intervals.slice(1, -1) : intervals
  const bpm = Math.round((600000 * middle.length) / middle.reduce((sum, ms) => sum + ms, 0)) / 10
  return { taps, bpm: bpm >= 30 && bpm <= 300 ? bpm : undefined }
}
