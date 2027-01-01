import { volumeDb } from './volume.ts'
import type { Clip, Range } from './model.ts'
export type FadeEdit = { type: 'fade'; id: string; side: 'in' | 'out'; frames: number }

export function checkFade(range?: Range) {
  if (
    range &&
    (!Number.isSafeInteger(range.a) ||
      !Number.isSafeInteger(range.b) ||
      range.a < -2592000 ||
      range.b <= range.a)
  )
    throw Error('페이드 구간이 유효하지 않습니다.')
}
export function setFade(c: Clip, a: FadeEdit) {
  if (!Number.isInteger(a.frames) || a.frames < 0 || a.frames > c.len)
    throw Error('클립의 길이 안에서 페이드를 설정하세요.')
  const end = c.offset + c.len
  return a.side === 'in'
    ? { fadeIn: a.frames ? { a: c.offset, b: c.offset + a.frames } : undefined }
    : { fadeOut: a.frames ? { a: end - a.frames, b: end } : undefined }
}
export function fadeLevel(c: Clip, sourceFrame: number) {
  const i = c.fadeIn,
    o = c.fadeOut
  let amp = 1
  if (i && sourceFrame < i.b) amp = Math.max(0, (sourceFrame - i.a) / (i.b - i.a))
  if (o && sourceFrame > o.a) amp *= Math.max(0, (o.b - sourceFrame) / (o.b - o.a))
  return c.volume ? amp * 10 ** (volumeDb(c.volume, sourceFrame) / 20) : amp
}
export function visibleFade(c: Clip, side: 'in' | 'out') {
  const f = side === 'in' ? c.fadeIn : c.fadeOut
  if (!f) return 0
  return Math.max(0, Math.min(c.offset + c.len, f.b) - Math.max(c.offset, f.a))
}
