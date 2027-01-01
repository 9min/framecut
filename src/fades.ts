import { volumeDb } from './volume.ts'
import type { Clip, Range } from './model.ts'
export const fadeShapes = ['linear', 'power', 'smooth', 'quadratic'] as const
export type FadeShape = (typeof fadeShapes)[number]
export const fadeNames: Record<FadeShape, string> = {
  linear: '선형',
  power: '일정 파워',
  smooth: 'S자',
  quadratic: '제곱',
}
export type Fade = Range & { curve?: FadeShape }
export type FadeEdit = { type: 'fade'; id: string; side: 'in' | 'out'; frames: number; curve?: FadeShape }
export function checkFade(range?: Fade) {
  if (
    range &&
    (!Number.isSafeInteger(range.a) ||
      !Number.isSafeInteger(range.b) ||
      range.a < -2592000 ||
      range.b <= range.a ||
      (range.curve !== undefined && !fadeShapes.includes(range.curve)))
  )
    throw Error('페이드 구간과 곡선을 확인하세요.')
}
export function setFade(c: Clip, a: FadeEdit, restart = false) {
  if (!Number.isInteger(a.frames) || a.frames < 0 || a.frames > c.len)
    throw Error('클립의 길이 안에서 페이드를 설정하세요.')
  const key = a.side === 'in' ? 'fadeIn' : 'fadeOut'
  const previous = c[key]
  const curve = a.curve ?? previous?.curve ?? 'linear'
  if (!fadeShapes.includes(curve)) throw Error('페이드 곡선을 확인하세요.')
  const end = c.offset + c.len
  const from = a.side === 'in' ? c.offset : end - a.frames
  // A curve-only edit on a trimmed clip keeps the phase of its original ramp.
  const span =
    !restart && a.curve !== undefined && previous && a.frames === visibleFade(c, a.side)
      ? { a: previous.a, b: previous.b }
      : { a: from, b: from + a.frames }
  const fade = a.frames ? (curve === 'linear' ? span : { ...span, curve }) : undefined
  return a.side === 'in' ? { fadeIn: fade } : { fadeOut: fade }
}
export function shapeLevel(t: number, curve?: FadeShape) {
  if (t <= 0) return 0
  if (t >= 1) return 1
  switch (curve) {
    case 'power':
      return Math.sin(t * Math.PI * 0.5)
    case 'smooth':
      return t * t * (3 - 2 * t)
    case 'quadratic':
      return t * t
    default:
      return t
  }
}
export function fadeLevel(c: Clip, sourceFrame: number) {
  const i = c.fadeIn,
    o = c.fadeOut
  let amp = 1
  if (i && sourceFrame < i.b) amp = shapeLevel((sourceFrame - i.a) / (i.b - i.a), i.curve)
  if (o && sourceFrame > o.a) amp *= shapeLevel((o.b - sourceFrame) / (o.b - o.a), o.curve)
  return c.volume ? amp * 10 ** (volumeDb(c.volume, sourceFrame) / 20) : amp
}
export function visibleFade(c: Clip, side: 'in' | 'out') {
  const f = side === 'in' ? c.fadeIn : c.fadeOut
  if (!f) return 0
  return Math.max(0, Math.min(c.offset + c.len, f.b) - Math.max(c.offset, f.a))
}
