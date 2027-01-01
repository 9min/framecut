import { soundingClip } from './camera-mic.ts'
import type { Project, Clip, Range } from './model.ts'
import type { Analysis } from './commands.ts'
import { layout, textRows, type Channel, type TextLane, type Lane } from './tracks.ts'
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
      sound.has(c.followAudio || c.pinnedMic ? soundingClip(p, c).asset : c.asset) &&
      c.start < target.start + target.len &&
      target.start < c.start + c.len,
  )
}
function cueIn(c: Clip, target: Clip, lane: TextLane) {
  return (
    c.lane === lane &&
    !c.disabled &&
    !!c.text.trim() &&
    c.start < target.start + target.len &&
    target.start < c.start + c.len
  )
}

export function controlTracks(p: Project, c: Clip): Lane[] {
  const t = layout(p)
  return [
    ...t.order.filter((l) => controlClips(p, c, l).length > 0),
    ...textRows(t).filter((l) => p.clips.some((x) => cueIn(x, c, l))),
  ]
}

// A transcript can remain hidden for clean exports. Disabled individual
// cues are excluded. Work scales with cue count, not with media length.
export function captionEnvelope(p: Project, target: Clip, lane: TextLane, request: DuckRequest) {
  if (request.thresholdDb !== undefined) throw Error('자막 기준에는 감지 음량을 설정할 수 없습니다.')
  const cues = p.clips.filter((c) => cueIn(c, target, lane)).sort((a, b) => a.start - b.start)
  if (!cues.length) throw Error('대상과 겹치는 자막이 없습니다.')
  return envelope(target.start, target.len, request, (add) => {
    for (const c of cues)
      add(Math.max(c.start, target.start), Math.min(c.start + c.len, target.start + target.len))
  })
}

// One stereo mean-square value per sequence frame. Merge short gaps so breaths
// do not bring the music up between words or produce overlapping fades.
export function duckEnvelope(power: Float32Array, start: number, request: DuckRequest): DuckResult {
  const trigger = 10 ** ((request.thresholdDb ?? duckDefaults.thresholdDb) / 10)
  return envelope(start, power.length, request, (add) => {
    for (let i = 0; i < power.length;) {
      if (power[i] < trigger) {
        i++
        continue
      }
      const a = i++
      while (i < power.length && power[i] >= trigger) i++
      add(start + a, start + i)
    }
  })
}
function envelope(
  start: number,
  length: number,
  request: DuckRequest,
  visit: (add: (a: number, b: number) => void) => void,
): DuckResult {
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
  const gap = Math.max(gapFrames, 2 * fadeFrames)
  const ranges: Range[] = []
  visit((a, b) => {
    const last = ranges.at(-1)
    if (last && a - last.b <= gap) last.b = Math.max(last.b, b)
    else ranges.push({ a, b })
    if (ranges.length > maxKeys / 4) throw Error('구간이 많습니다. 짧은 쉼을 더 길게 묶거나 클립을 나누세요.')
  })
  if (!ranges.length) throw Error('기준보다 큰 소리를 찾지 못했습니다. 감지 기준을 낮춰 보세요.')
  const points: VolumePoint[] = []
  const last = start + length - 1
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
