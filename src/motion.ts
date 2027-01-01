import { isAudio as isAudioTrack } from './tracks.ts'
import type { Clip } from './model.ts'
export const axes = ['x', 'y', 'scale', 'angle', 'opacity'] as const
export type Pose = Pick<Clip, (typeof axes)[number]>
export type Curve = 'linear' | 'smooth' | 'hold'
export type Point = Pose & { frame: number; curve: Curve }
export type MotionEdit =
  | { type: 'keyframe'; id: string; frame: number; patch: Partial<Pose> & Pick<Clip, 'blend'>; curve?: Curve }
  | { type: 'removeKey'; id: string; frame: number }
  | { type: 'resetMotion'; id: string }
export function checkMotion(c: Clip) {
  if (c.motion === undefined) return
  if (!Array.isArray(c.motion) || isAudioTrack(c.lane) || c.motion.length > 2000)
    throw Error('키프레임 정보를 확인하세요.')
  // A replaced source can retain an incoming curve anchored before source zero.
  let prev = -2592001
  for (const p of c.motion) {
    if (
      !Number.isSafeInteger(p.frame) ||
      p.frame <= prev ||
      !axes.every((k) => Number.isFinite(p[k])) ||
      !['linear', 'smooth', 'hold'].includes(p.curve) ||
      Math.abs(p.x) > 100 ||
      Math.abs(p.y) > 100 ||
      Math.abs(p.angle) > 180 ||
      p.scale < 1 ||
      p.scale > 800 ||
      p.opacity < 0 ||
      p.opacity > 100
    )
      throw Error('키프레임 범위를 확인하세요.')
    prev = p.frame
  }
}

// Keyframes follow source time. A cut or ripple keeps the interpolation on both sides intact.
export function pose(c: Clip, timeline: number, step = 1): Point {
  const f = Math.max(c.offset, Math.min(c.offset + c.len - step, timeline - c.start + c.offset))
  const keys = c.motion
  if (!keys?.length)
    return { frame: f, x: c.x, y: c.y, scale: c.scale, angle: c.angle, opacity: c.opacity, curve: 'smooth' }
  let lo = 0,
    hi = keys.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (keys[mid].frame <= f) lo = mid + 1
    else hi = mid
  }
  const l = keys[lo - 1],
    r = keys[lo]
  if (!l || !r || l.frame === f || l.curve === 'hold') return { ...(l || r), frame: f }
  const t = (f - l.frame) / (r.frame - l.frame),
    e = l.curve === 'smooth' ? t * t * (3 - 2 * t) : t
  const out = { ...l, frame: f }
  for (const k of axes) out[k] = l[k] + (r[k] - l[k]) * e
  return out
}
export function keyEdit(c: Clip, a: MotionEdit) {
  if (isAudioTrack(c.lane)) throw Error('영상이나 자막을 선택하세요.')
  if (a.type === 'resetMotion') return { motion: undefined }
  if (!Number.isInteger(a.frame) || a.frame < c.start || a.frame >= c.start + c.len)
    throw Error('선택한 클립 안에 재생 헤드를 놓으세요.')
  const current = pose(c, a.frame)
  const other = (c.motion || []).filter((k) => k.frame !== current.frame)
  if (a.type === 'removeKey') {
    if (other.length === (c.motion?.length ?? 0)) throw Error('이 위치에 키프레임이 없습니다.')
    return { motion: other.length ? other : undefined }
  }
  // A composite reset can update opacity at this point and the mode on the
  // whole clip in one undo step. Never copy a blend mode into the motion keys.
  const { blend, ...values } = a.patch
  const next = { ...current, ...values, curve: a.curve || current.curve, frame: current.frame }
  return {
    ...(blend === undefined ? {} : { blend }),
    motion: [...other, next].sort((a, b) => a.frame - b.frame),
  }
}
