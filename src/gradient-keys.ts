import type { Clip } from './model.ts'
import type { Gradient } from './gradient.ts'

const axes = ['x1', 'y1', 'x2', 'y2', 'hold'] as const
type Geometry = Pick<Gradient, (typeof axes)[number]>
export type GradientKey = Geometry & { frame: number }
export const gradientLimit = 512
export const clock = (c: Clip, t: number, step = 1) =>
  Math.max(c.offset, Math.min(c.offset + c.len - step, c.offset + t - c.start))

export function validGeometry(g: Geometry) {
  return (
    !!g &&
    axes.every((a) => Number.isFinite(g[a]) && g[a] >= 0 && g[a] <= 100) &&
    g.hold <= 95 &&
    Math.hypot(g.x2 - g.x1, g.y2 - g.y1) >= 1 - 1e-8
  )
}
export function validKeys(keys: GradientKey[] | undefined) {
  if (keys === undefined) return true
  if (!Array.isArray(keys) || !keys.length || keys.length > gradientLimit) return false
  let prev = -2592001
  for (const k of keys) {
    if (
      !validGeometry(k) ||
      Object.keys(k).length !== 6 ||
      !Number.isSafeInteger(k.frame) ||
      k.frame <= prev ||
      k.frame > 2592000
    )
      return false
    prev = k.frame
  }
  return true
}
function keyAt(g: Geometry, frame: number): GradientKey {
  const { x1, y1, x2, y2, hold } = g
  return { x1, y1, x2, y2, hold, frame }
}
export function sampleGradient(g: Gradient, f: number): Gradient {
  const keys = g.keys
  if (!keys?.length) return g
  let lo = 0,
    hi = keys.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (keys[mid].frame <= f) lo = mid + 1
    else hi = mid
  }
  const a = keys[lo - 1],
    b = keys[lo]
  const first = a ?? b
  const result = { ...g }
  for (const k of axes) result[k] = first[k]
  if (!a || !b || a.frame === f) return result
  const t = (f - a.frame) / (b.frame - a.frame)
  for (const k of axes) result[k] = a[k] + (b[k] - a[k]) * t
  // Opposite vectors can shrink to a point. Keep the previous direction
  // until the two handles cross, then use the next one. Keep both in frame.
  const dx = result.x2 - result.x1,
    dy = result.y2 - result.y1
  if (Math.hypot(dx, dy) < 1) {
    const direction = dx * (a.x2 - a.x1) + dy * (a.y2 - a.y1) >= 0 ? a : b
    const length = Math.hypot(direction.x2 - direction.x1, direction.y2 - direction.y1)
    const x = (direction.x2 - direction.x1) / length,
      y = (direction.y2 - direction.y1) / length
    result.x1 = Math.max(0, -x, Math.min(100, 100 - x, result.x1))
    result.y1 = Math.max(0, -y, Math.min(100, 100 - y, result.y1))
    result.x2 = result.x1 + x
    result.y2 = result.y1 + y
  }
  return result
}
export function gradientKey(c: Clip, t: number, mode: 'set' | 'remove' | 'clear', next?: Gradient): Gradient {
  const g = c.grade?.gradient
  if (!g) throw Error('그라데이션을 먼저 적용하세요.')
  if (!Number.isInteger(t) || t < c.start || t >= c.start + c.len)
    throw Error('클립 안에 재생 헤드를 놓으세요.')
  const f = clock(c, t)
  const value = next ?? sampleGradient(g, f)
  const keys = g.keys?.filter((k) => k.frame !== f) ?? []
  if (mode === 'clear') return { ...value, keys: undefined }
  if (mode === 'remove') {
    if (!g.keys || keys.length === g.keys.length) throw Error('이 위치에 그라데이션 키가 없습니다.')
    return keys.length ? { ...g, keys } : { ...value, keys: undefined }
  }
  if (keys.length >= gradientLimit)
    throw Error('그라데이션 키는 최대 ' + gradientLimit + '개까지 저장할 수 있습니다.')
  keys.push(keyAt(value, f))
  return { ...g, keys: keys.sort((a, b) => a.frame - b.frame) }
}
export function moveGradient(c: Clip, shift: number) {
  const g = c.grade?.gradient
  if (!g?.keys || !shift) return c.grade
  return { ...c.grade, gradient: { ...g, keys: g.keys.map((k) => ({ ...k, frame: k.frame + shift })) } }
}
export function fitGradient(c: Clip, offset: number, len: number) {
  const g = c.grade?.gradient
  if (!g?.keys) return c.grade
  const mapped = new Map<number, GradientKey>()
  const end = c.offset + c.len - 1
  for (const k of [
    keyAt(sampleGradient(g, c.offset), c.offset),
    ...g.keys,
    keyAt(sampleGradient(g, end), end),
  ]) {
    if (k.frame < c.offset || k.frame > end) continue
    const frame = offset + (c.len === 1 ? 0 : Math.round(((k.frame - c.offset) * (len - 1)) / (c.len - 1)))
    if (len !== 1 || !mapped.size) mapped.set(frame, { ...k, frame })
  }
  if (mapped.size > gradientLimit) throw Error('길이 조절 후 그라데이션 키 개수가 한도를 넘습니다.')
  return { ...c.grade, gradient: { ...g, keys: [...mapped.values()] } }
}
export function freezeGradient(c: Clip, t: number) {
  const g = c.grade?.gradient
  if (!g?.keys) return c.grade
  return { ...c.grade, gradient: { ...sampleGradient(g, clock(c, t)), keys: undefined } }
}
