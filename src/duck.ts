import type { Project, Clip, Range } from './model.ts'
import type { Analysis } from './commands.ts'
import { layout, type Channel } from './tracks.ts'
import { maxKeys, type VolumePoint } from './volume.ts'

export type DuckRequest = Extract<Analysis, { type: 'duck' }>
export type DuckResult = { ranges: Range[]; points: VolumePoint[] }
export const duckDefaults = { thresholdDb: -32, reductionDb: 12, fadeFrames: 6, gapFrames: 12 }
export function controlClips(p: Project, target: Clip, lane: Channel) {
  if (target.lane === lane || p.muted[lane] || p.mixer?.[lane]?.mute) return []
  const sound = new Set(p.assets.filter((a) => a.hasSound).map((a) => a.id))
  return p.clips.filter(
    (c) =>
      c.lane === lane &&
      !c.muted &&
      !c.disabled &&
      c.clock?.from !== 0 &&
      sound.has(c.asset) &&
      c.start < target.start + target.len &&
      target.start < c.start + c.len,
  )
}
export const controlTracks = (p: Project, c: Clip) =>
  layout(p).order.filter((l) => controlClips(p, c, l).length > 0)

// One stereo mean-square value per sequence frame. Merge short gaps so breaths
// do not bring the music up between words or produce overlapping fades.
export function duckEnvelope(power: Float32Array, start: number, request: DuckRequest): DuckResult {
  const opts = { ...duckDefaults, ...request }
  const { thresholdDb, reductionDb, fadeFrames, gapFrames } = opts
  if (
    !Number.isFinite(thresholdDb) ||
    thresholdDb < -60 ||
    thresholdDb > -6 ||
    !Number.isFinite(reductionDb) ||
    reductionDb < 1 ||
    reductionDb > 36 ||
    !Number.isInteger(fadeFrames) ||
    fadeFrames < 1 ||
    fadeFrames > 90 ||
    !Number.isInteger(gapFrames) ||
    gapFrames < 0 ||
    gapFrames > 150
  )
    throw Error('덕킹 설정 범위를 확인하세요.')
  const trigger = 10 ** (thresholdDb / 10),
    gap = Math.max(gapFrames, 2 * fadeFrames)
  const ranges: Range[] = []
  for (let i = 0; i < power.length; i++) {
    if (power[i] < trigger) continue
    const f = start + i
    const last = ranges.at(-1)
    if (last && f - last.b <= gap) last.b = f + 1
    else ranges.push({ a: f, b: f + 1 })
    if (ranges.length > maxKeys / 4) throw Error('구간이 많습니다. 짧은 쉼을 더 길게 묶거나 클립을 나누세요.')
  }
  if (!ranges.length) throw Error('기준보다 큰 소리를 찾지 못했습니다. 감지 기준을 낮춰 보세요.')
  const points: VolumePoint[] = []
  const last = start + power.length - 1
  function add(frame: number, db: number) {
    const prev = points.at(-1)
    if (prev?.frame === frame) prev.db = Math.min(prev.db, db)
    else points.push({ frame, db })
  }
  for (const { a, b } of ranges) {
    add(Math.max(start, a - fadeFrames), 0)
    add(a, -reductionDb)
    add(Math.min(b, last), -reductionDb)
    if (b < last) add(Math.min(last, b + fadeFrames), 0)
  }
  return { ranges, points }
}
