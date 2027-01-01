import { fitGradient, freezeGradient } from './gradient-keys.ts'
import { cameraFrame } from './camera-time.ts'
import { FPS } from './primitives.ts'
import { scaleVolume } from './volume.ts'
import { isAudio as isAudioTrack, isVideo } from './tracks.ts'
import { pose, type Point } from './motion.ts'
import type { Fade } from './fades.ts'
import type { Clip, Project } from './model.ts'

// The virtual clock stays anchored to the original edit when a clip is split or trimmed.
export type Clock = {
  lo: number
  hi: number
  duration: number
  from: number
  to: number
  // Distinguish editorial speed ramps from exact recorder and camera clocks.
  manualRate?: true
  // Keep the master’s frame choices when resolving a calibrated video angle.
  snapFrames?: true
  reverse: boolean
  preservePitch?: boolean
}
export type SpeedEdit = {
  type: 'speed'
  id: string
  from: number
  to?: number
  reverse?: boolean
  preservePitch?: boolean
  ripple?: boolean
  linked?: boolean
}
export type DurationEdit = {
  type: 'fitDuration'
  anchor?: 'start' | 'end'
  id: string
  frames: number
  preservePitch?: boolean
  reverse?: boolean
  ripple?: boolean
  linked?: boolean
}
export type HoldEdit = { type: 'hold'; id: string; frame: number; frames: number }
export function rateLabel(r: Clock) {
  return r.from === 0
    ? '정지'
    : (r.reverse ? '◀ ' : '') +
        Number(r.from.toFixed(4)) +
        (r.from === r.to ? '' : '→' + Number(r.to.toFixed(4))) +
        '%'
}
export function sourceTime(c: Clip, position: number) {
  const r = c.clock
  if (!r) return position
  if (r.from === 0) return r.lo
  const t = Math.min(1, Math.max(0, position / r.duration))
  const x = (t * (2 * r.from + (r.to - r.from) * t)) / (r.from + r.to)
  const span = (r.hi - r.lo) * x
  return r.reverse ? r.hi - span : r.lo + span
}
// Resolve boundary ties at microsecond precision, below the smallest video tick.
export const sampleMargin = 1e-6
export function pictureTime(c: Clip, position: number, step = 1) {
  if (c.visual) return cameraFrame(c.visual, position)
  if (c.clock?.snapFrames) {
    // The continuous clock is also used for sample-accurate audio. Resolve
    // ties towards the next video frame, then interpolate for fractional fps.
    const n = Math.floor(position)
    const at = (t: number) => Math.round(sourceTime(c, t) + 1e-8)
    const left = at(n)
    return n === position ? left : left + (at(n + 1) - left) * (position - n)
  }
  const s = sourceTime(c, position)
  if (!c.clock?.reverse) return s
  // At a reverse cut use the frame immediately before the mapped source
  // boundary. A different export cadence must not quantize the source grid.
  const before =
    step === 1 || step === 0.5 ? (Math.ceil(s / step - 1e-8) - 1) * step : s - 2 * FPS * sampleMargin
  return Math.max(c.clock.lo, before)
}
const valid = (n: number) => Number.isFinite(n) && n >= 25 && n <= 400
// A trim can start partway through a speed ramp. Use the two displayed
// source boundaries rather than the duration of the original clock.
export function speedForFrames(c: Clip, frames: number) {
  if (!Number.isSafeInteger(frames) || frames < 1 || frames > 2592000)
    throw Error('원하는 길이를 프레임 수로 지정하세요.')
  const span = Math.abs(sourceTime(c, c.offset + c.len) - sourceTime(c, c.offset))
  const rate = (span * 100) / frames
  if (!valid(rate) && !(rate >= 25 - 1e-8 && rate <= 400 + 1e-8))
    throw Error('속도가 25~400%가 되도록 길이를 조절하세요.')
  return Math.max(25, Math.min(400, rate))
}
// An aligned microphone or an exact four-point fit can need fractional rates.
// Permit them only on a uniform clock that matches the source bounds exactly.
function calibrated(c: Clip, r: Clock) {
  return (
    (isAudioTrack(c.lane) ||
      (isVideo(c.lane) &&
        (r.snapFrames === true || (Number.isSafeInteger(r.lo) && Number.isSafeInteger(r.hi))))) &&
    Number.isFinite(r.from) &&
    !r.reverse &&
    r.from === r.to &&
    r.from >= 25 &&
    r.from <= 400 &&
    Math.abs(((r.hi - r.lo) * 100) / r.duration - r.from) < 1e-6
  )
}
export function checkClock(c: Clip, frames: number) {
  const r = c.clock
  if (!r) return
  if (
    !Number.isSafeInteger(r.duration) ||
    r.duration < 1 ||
    r.duration > 2592000 ||
    r.duration < c.offset + c.len ||
    !Number.isFinite(r.lo) ||
    !Number.isFinite(r.hi) ||
    r.lo < 0 ||
    r.hi > frames ||
    r.lo >= frames ||
    typeof r.reverse !== 'boolean' ||
    (r.snapFrames !== undefined &&
      (r.snapFrames !== true ||
        !calibrated(c, r) ||
        !!c.visual ||
        !!c.rig ||
        Math.round(sourceTime(c, r.duration - 1) + 1e-8) >= frames)) ||
    (r.manualRate !== undefined && (r.manualRate !== true || r.from === 0)) ||
    (!r.manualRate && (!Number.isInteger(r.from) || !Number.isInteger(r.to)) && !calibrated(c, r)) ||
    (r.preservePitch !== undefined && (r.from === 0 || typeof r.preservePitch !== 'boolean')) ||
    (r.from === 0
      ? r.to !== 0 || r.hi !== r.lo || r.reverse || isAudioTrack(c.lane)
      : !valid(r.from) ||
        !valid(r.to) ||
        r.hi <= r.lo ||
        Math.max(1, Math.round(((r.hi - r.lo) * 200) / (r.from + r.to))) !== r.duration)
  )
    throw Error('속도 변경 구간이 원본을 벗어납니다.')
}
export function retimed(c: Clip, a: SpeedEdit): Clip {
  if (c.rig) throw Error('멀티캠 편집을 적용하기 전 원본의 속도를 확인하세요.')
  if (c.visual) throw Error('A/B 테이크 교체 전 원본에서 속도를 설정하세요.')
  if (c.clock?.from === 0) throw Error('정지 프레임에는 속도를 지정할 수 없습니다.')
  const { from, to = from, reverse = false } = a
  // A pitch-only edit on a trimmed ramp must keep the original clock and phase.
  if (c.clock && c.clock.from === from && c.clock.to === to && c.clock.reverse === reverse) {
    if (a.preservePitch === undefined) return c
    const clock = { ...c.clock }
    if (a.preservePitch) clock.preservePitch = true
    else delete clock.preservePitch
    return { ...c, clock }
  }
  if (!valid(from) || !valid(to)) throw Error('재생 속도를 25~400%로 지정하세요.')
  const left = sourceTime(c, c.offset),
    right = sourceTime(c, c.offset + c.len)
  const lo = Math.min(left, right),
    hi = Math.max(left, right)
  const len = Math.max(1, Math.round(((hi - lo) * 200) / (from + to)))
  const regular = !reverse && from === 100 && to === 100 && Number.isInteger(lo) && Number.isInteger(hi)
  const clock: Clock | undefined = regular ? undefined : { lo, hi, duration: len, from, to, reverse }
  if (clock && (!Number.isInteger(from) || !Number.isInteger(to))) clock.manualRate = true
  if (clock && (a.preservePitch ?? c.clock?.preservePitch)) clock.preservePitch = true
  const offset = regular ? lo : 0
  const shift = (pos: number) => offset + Math.round(((pos - c.offset) * len) / c.len)
  function fade(f?: Fade) {
    if (!f) return
    const a = shift(f.a),
      b = shift(f.b)
    return b > a ? { ...f, a, b } : undefined
  }
  let motion: Point[] | undefined
  if (c.motion?.length) {
    const keys = new Map<number, Point>()
    for (const k of [pose(c, c.start), ...c.motion, pose(c, c.start + c.len - 1)]) {
      if (k.frame < c.offset || k.frame >= c.offset + c.len) continue
      const frame = Math.min(offset + len - 1, shift(k.frame))
      keys.set(frame, { ...k, frame })
    }
    motion = [...keys.values()].sort((a, b) => a.frame - b.frame)
  }
  return {
    ...c,
    clock,
    len,
    offset,
    motion,
    ...(c.grade?.gradient?.keys ? { grade: fitGradient(c, offset, len) } : {}),
    volume: scaleVolume(c, offset, len),
    fadeIn: fade(c.fadeIn),
    fadeOut: fade(c.fadeOut),
  }
}
export function timing(p: Project, c: Clip, a: SpeedEdit | HoldEdit | DurationEdit) {
  const requested = a.type === 'fitDuration' ? a.frames : undefined
  const endFixed = a.type === 'fitDuration' && a.anchor === 'end'
  if (endFixed && a.type === 'fitDuration' && a.ripple)
    throw Error('끝을 고정하면 다음 클립을 이동할 수 없습니다.')
  if (a.type === 'fitDuration') {
    a = {
      type: 'speed',
      id: a.id,
      from: speedForFrames(c, a.frames),
      reverse: a.reverse ?? c.clock?.reverse,
      preservePitch: a.preservePitch,
      ripple: a.ripple,
    }
  }
  const kind = p.assets.find((x) => x.id === c.asset)?.kind
  if (!kind || kind === 'image') throw Error('영상이나 오디오 클립을 선택하세요.')
  const stop = c.start + c.len
  const after: Clip[] = []
  let delta = 0
  if (a.type === 'speed') {
    let result = retimed(c, a)
    if (endFixed) {
      const start = stop - result.len
      if (start < 0) throw Error('시작점 앞에 여유 공간이 부족합니다.')
      result = { ...result, start }
    }
    if (requested !== undefined && result.len !== requested)
      throw Error('지정한 프레임 수로 조정할 수 없습니다.')
    after.push(result)
    if (!endFixed && a.ripple !== false) delta = result.len - c.len
  } else {
    const cut = a.frame - c.start
    if (isAudioTrack(c.lane) || kind !== 'video' || cut < 0 || cut >= c.len || !Number.isInteger(cut))
      throw Error('영상 클립 안에 재생 헤드를 놓으세요.')
    if (!Number.isInteger(a.frames) || a.frames < 1 || a.frames > 1800)
      throw Error('정지 길이를 1프레임~60초로 지정하세요.')
    delta = a.frames
    const f = pictureTime(c, c.offset + cut)
    if (cut) after.push({ ...c, id: crypto.randomUUID(), len: cut })
    const { x, y, scale, angle, opacity } = pose(c, a.frame)
    after.push({
      ...c,
      x,
      y,
      scale,
      angle,
      opacity,
      motion: undefined,
      ...(c.grade?.gradient?.keys ? { grade: freezeGradient(c, a.frame) } : {}),
      asset: c.visual?.id || c.asset,
      visual: undefined,
      rig: undefined,
      followAudio: undefined,
      pinnedMic: undefined,
      audioChannels: undefined,
      eq: undefined,
      start: a.frame,
      len: delta,
      offset: 0,
      clock: { lo: f, hi: f, duration: delta, from: 0, to: 0, reverse: false },
      muted: true,
      volume: undefined,
      fadeIn: undefined,
      fadeOut: undefined,
    })
    after.push({
      ...c,
      id: crypto.randomUUID(),
      start: a.frame + delta,
      offset: c.offset + cut,
      len: c.len - cut,
    })
  }
  return p.clips.flatMap((x) =>
    x.id === c.id
      ? after
      : delta && x.lane === c.lane && x.start >= stop
        ? [{ ...x, start: x.start + delta }]
        : [x],
  )
}
