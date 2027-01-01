import type { Project, Range } from './model.ts'
import { isVideo, layout } from './tracks.ts'
import { members } from './selection.ts'
import { timelineIndex, afterStart } from './frame-index.ts'

export const jumpTargets = [
  'previousPoint',
  'nextPoint',
  'previousMarker',
  'nextMarker',
  'in',
  'out',
] as const
type Target = (typeof jumpTargets)[number]

export function jumpFrame(p: Project, f: number, to: Target, range: Partial<Range> = {}) {
  const { length, byLane } = timelineIndex(p.clips)
  if (to === 'in' || to === 'out') {
    const frame = to === 'in' ? range.a : range.b
    if (frame === undefined || frame < 0 || frame > length) throw Error('먼저 해당 구간 지점을 지정하세요.')
    return frame
  }
  const prev = to === 'previousMarker' || to === 'previousPoint'
  let best: number | undefined
  for (const frame of p.markers) {
    if (frame < 0 || frame > length || !Number.isSafeInteger(frame)) continue
    if (
      prev
        ? frame < f && (best === undefined || frame > best)
        : frame > f && (best === undefined || frame < best)
    )
      best = frame
  }
  if (to === 'previousMarker' || to === 'nextMarker') {
    if (best === undefined) throw Error(prev ? '이전 마커가 없습니다.' : '다음 마커가 없습니다.')
    return best
  }
  best ??= prev ? 0 : length
  // At a cut both touching edges belong to the current point. For each
  // non-overlapping track only one adjacent start or end can be closer.
  for (const list of byLane.values()) {
    const right = afterStart(list, f)
    const left = list[right - 1]
    if (prev) {
      const c = left?.start === f ? list[right - 2] : left
      if (c) best = c.start + c.len < f ? Math.max(best, c.start + c.len) : Math.max(best, c.start)
    } else if (left && left.start + left.len > f) {
      best = Math.min(best, left.start + left.len)
    } else if (list[right]) best = Math.min(best, list[right].start)
  }
  return best
}
export function markRange(p: Project, f: number, source: 'clip' | 'selection', ids: string[]): Range {
  if (source === 'selection') {
    let a = Infinity,
      b = 0
    for (const c of members(p, ids)) {
      a = Math.min(a, c.start)
      b = Math.max(b, c.start + c.len)
    }
    if (a >= b) throw Error('구간으로 지정할 클립을 선택하세요.')
    return { a, b }
  }
  const { byLane } = timelineIndex(p.clips)
  for (const lane of layout(p).order) {
    const track = byLane.get(lane)
    if (!track || !isVideo(lane) || p.muted[lane]) continue
    const c = track[afterStart(track, f) - 1]
    if (c && !c.disabled && !c.adjustment && f < c.start + c.len) return { a: c.start, b: c.start + c.len }
  }
  throw Error('재생 헤드를 보이는 영상 위에 놓으세요.')
}
