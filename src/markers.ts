// Model edits replace marker arrays. Most are already sorted. Older archives
// can contain duplicate or unordered entries, so normalize without mutation.
const ordered = new WeakMap<number[], { size: number; points: number[] }>()
export function markerIndex(frames: number[]) {
  const cached = ordered.get(frames)
  if (cached?.size === frames.length) return cached.points
  let points = frames
  if (!frames.every((f, i) => Number.isSafeInteger(f) && f >= 0 && (!i || f > frames[i - 1])))
    points = [...new Set(frames.filter((f) => Number.isSafeInteger(f) && f >= 0))].sort((a, b) => a - b)
  ordered.set(frames, { size: frames.length, points })
  return points
}
export function lowerBound(points: number[], value: number, lo = 0) {
  let hi = points.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (points[mid] < value) lo = mid + 1
    else hi = mid
  }
  return lo
}
export function adjacentMarker(frames: number[], head: number, end: number, prev: boolean) {
  const points = markerIndex(frames)
  const i = prev ? lowerBound(points, Math.min(head, end + 1)) - 1 : lowerBound(points, Math.floor(head) + 1)
  const f = points[i]
  return f <= end ? f : undefined
}

// Anchor bins to the sequence origin. Panning then preserves the first
// timestamp and count of each on-screen group. Skip over dense intervals.
export function markerGroups(points: number[], scale: number, low: number, high: number) {
  const groups: { frame: number; last: number; count: number }[] = []
  const width = 14
  const dense = points.length > 200
  let i = dense ? lowerBound(points, (Math.floor(low / width) * width) / scale) : 0
  while (i < points.length && (!dense || points[i] * scale <= high)) {
    const frame = points[i]
    const next = ((Math.floor((frame * scale) / width) + 1) * width) / scale
    const j = dense && points[i + 1] < next ? lowerBound(points, next, i + 1) : i + 1
    groups.push({ frame, last: points[j - 1], count: j - i })
    i = j
  }
  return groups
}
