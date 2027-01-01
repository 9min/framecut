import type { Clip } from './model.ts'
export type VolumePoint = { frame: number; db: number }
export type VolumeEdit = {
  type: 'volume'
  id: string
  points: { frame: number; db: number | null }[]
  replace?: boolean
}
export const maxKeys = 2400
export function checkVolume(points?: VolumePoint[]) {
  if (points === undefined) return
  if (!Array.isArray(points) || !points.length || points.length > maxKeys)
    throw Error('클립당 음량 키프레임은 최대 ' + maxKeys + '개입니다.')
  // Preserve the slope of trimmed envelopes when rebasing a source.
  let prev = -2592001
  for (const k of points) {
    if (
      !k ||
      !Number.isSafeInteger(k.frame) ||
      k.frame <= prev ||
      !Number.isFinite(k.db) ||
      k.db < -60 ||
      k.db > 12
    )
      throw Error('음량 키프레임의 시간과 레벨을 확인하세요.')
    prev = k.frame
  }
}
// Anchor the envelope to the same virtual source clock as fades, including trims.
export function volumeDb(keys: VolumePoint[] | undefined, t: number) {
  if (!keys?.length) return 0
  let lo = 0,
    hi = keys.length - 1
  if (t <= keys[lo].frame) return keys[lo].db
  if (t >= keys[hi].frame) return keys[hi].db
  while (hi - lo > 1) {
    const mid = (hi + lo) >> 1
    if (keys[mid].frame <= t) lo = mid
    else hi = mid
  }
  const a = keys[lo],
    b = keys[hi]
  return a.db === b.db ? a.db : a.db + ((t - a.frame) / (b.frame - a.frame)) * (b.db - a.db)
}
export function volumeEdit(c: Clip, op: VolumeEdit) {
  if (!op.replace && !op.points.length) throw Error('변경할 키프레임을 선택하세요.')
  const keys = new Map((op.replace ? [] : c.volume || []).map((k) => [k.frame, k.db]))
  for (const p of op.points) {
    if (!Number.isSafeInteger(p.frame) || p.frame < c.start || p.frame >= c.start + c.len)
      throw Error('클립 안의 시간에 음량 키프레임을 설정하세요.')
    const f = p.frame - c.start + c.offset
    if (p.db === null) {
      if (!keys.delete(f)) throw Error('해당 시점에 음량 키프레임이 없습니다.')
    } else keys.set(f, p.db)
  }
  if (!keys.size) return
  const points = Array.from(keys, ([frame, db]) => ({ frame, db })).sort((a, b) => a.frame - b.frame)
  checkVolume(points)
  return points
}
export function scaleVolume(c: Clip, offset: number, len: number) {
  if (!c.volume?.length) return
  const points = new Map<number, number>()
  points.set(offset, volumeDb(c.volume, c.offset))
  for (const k of c.volume) {
    if (k.frame < c.offset || k.frame >= c.offset + c.len) continue
    const f = offset + Math.round(((k.frame - c.offset) * len) / c.len)
    if (f < offset + len) points.set(f, k.db)
  }
  points.set(offset + len - 1, volumeDb(c.volume, c.offset + c.len - 1))
  return Array.from(points, ([frame, db]) => ({ frame, db })).sort((a, b) => a.frame - b.frame)
}
