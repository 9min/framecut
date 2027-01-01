import { FPS, SPF, clip, type Asset, type Project, type Range } from './model.ts'
import { mix, type Bank } from './media.ts'

const parts = 4
export const syncWindow = 30 * FPS
export const reach = 20 * FPS
export type Trace = { a: Float32Array; b: Float32Array; base: number; parts: number }
export type Alignment = { trace?: Trace; delta: number; score: number; separation: number; overlap: number }
export type SyncRequest = { trace?: boolean; type: 'waveSync'; range: Range; guess: number }

export function correlate(a: Float32Array, b: Float32Array, base: number, guess: number): Alignment {
  const required = Math.max(2 * FPS * parts, Math.ceil(0.42 * Math.min(a.length, b.length)))
  if (Math.min(a.length, b.length) < required) throw Error('두 원본에 2초 이상 겹치는 소리가 필요합니다.')
  const center = (guess - base) * parts
  const min = Math.max(center - reach * parts, required - a.length)
  const max = Math.min(center + reach * parts, b.length - required)
  if (max < min) throw Error('싱크 값을 조정해 탐색 범위를 원본 안으로 옮기세요.')
  const scores = new Float64Array(max - min + 1)
  let peak = -1,
    best = 0,
    count = 0
  for (let d = min; d <= max; d++) {
    const start = Math.max(0, -d),
      end = Math.min(a.length, b.length - d),
      n = end - start
    let x = 0,
      y = 0,
      xx = 0,
      yy = 0,
      xy = 0
    for (let i = start; i < end; i++) {
      const u = a[i],
        v = b[i + d]
      x += u
      y += v
      xx += u * u
      yy += v * v
      xy += u * v
    }
    const vx = xx - (x * x) / n,
      vy = yy - (y * y) / n
    const score = Math.min(vx, vy) / n < 0.0025 ? -1 : (xy - (x * y) / n) / Math.sqrt(vx * vy)
    scores[d - min] = score
    if (score > peak) {
      peak = score
      best = d
      count = n
    }
  }
  if (peak < 0.6) throw Error('일치하는 소리를 찾지 못했습니다. 공통 대사가 있는 곳에서 다시 시도하세요.')
  let runner = -1
  for (let d = min; d <= max; d++)
    if (Math.abs(d - best) > parts * 2) runner = Math.max(runner, scores[d - min])
  if (peak - runner < 0.08)
    throw Error('비슷한 소리가 여러 번 반복됩니다. 다른 구간을 선택하거나 수동 싱크를 사용하세요.')
  return {
    delta: base + Math.round(best / parts),
    score: peak,
    separation: peak - runner,
    overlap: Math.floor(count / parts),
  }
}

// Keep quarter-frame log RMS bins. Independent channel power avoids cancelling
// opposite-polarity microphones. PCM is released after the six-frame mix block.
async function envelope(
  p: Project,
  asset: Asset,
  bank: Bank,
  start: number,
  end: number,
  step: (v: number) => void,
) {
  const samplesPerBin = SPF / parts
  const values = new Float32Array((end - start) * parts)
  const doc = { ...p, clips: [clip(asset, 0)], mixer: undefined, muted: {} }
  let n = 0
  for await (const { samples } of mix(doc, bank, start, end)) {
    for (let i = 0; i < samples.length;) {
      let sum = 0
      const limit = i + 2 * samplesPerBin
      for (; i < limit; i++) sum += samples[i] * samples[i]
      values[n++] = Math.log1p(500 * Math.sqrt(sum / (2 * samplesPerBin)))
    }
    step(n / values.length)
  }
  return values
}
export async function estimate(
  p: Project,
  bank: Bank,
  { range, guess, trace }: SyncRequest,
  report: (n: number) => void,
) {
  const [ref, other] = p.assets
  const start = Math.max(0, range.a + guess - reach),
    end = Math.min(other.frames, range.b + guess + reach)
  if (end - start < 2 * FPS) throw Error('보조 원본의 싱크와 길이를 확인하세요.')
  const a = await envelope(p, ref, bank, range.a, range.b, (n) => report(n * 0.35))
  const b = await envelope(p, other, bank, start, end, (n) => report(0.35 + n * 0.55))
  const base = start - range.a
  const result = correlate(a, b, base, guess)
  if (trace) result.trace = { a, b, base, parts }
  return result
}
