import { markerIndex, lowerBound } from './markers.ts'
export type MarkerEdit = {
  type: 'editMarkers'
  // Both endpoints denote existing marker positions, unlike timeline OUT.
  target?: { first: number; last: number }
  mode:
    | { kind: 'shift'; frames: number }
    | { kind: 'thin'; every: number; keepLast?: boolean }
    | { kind: 'remove' }
}
export function markerBatch(frames: number[], end: number, { target, mode }: MarkerEdit) {
  const points = markerIndex(frames)
  if (
    target &&
    (!Number.isSafeInteger(target.first) ||
      !Number.isSafeInteger(target.last) ||
      target.first < 0 ||
      target.last < target.first)
  )
    throw Error('마커 범위의 처음과 끝을 확인하세요.')
  const a = target ? lowerBound(points, target.first) : 0
  const b = target ? lowerBound(points, target.last + 1) : points.length
  const count = b - a
  if (count <= 0) throw Error('범위 안에 마커가 없습니다.')
  const selected = points.slice(a, b)
  let next: number[]
  if (mode.kind === 'shift') {
    const delta = mode.frames
    if (!Number.isSafeInteger(delta) || !delta) throw Error('이동할 프레임 수를 입력하세요.')
    if (selected[0] + delta < 0 || selected.at(-1)! + delta > end)
      throw Error('시퀀스의 처음과 끝 안에서만 이동할 수 있습니다.')
    next = selected.map((f) => f + delta)
  } else if (mode.kind === 'thin') {
    if (!Number.isInteger(mode.every) || mode.every < 2 || mode.every > 100)
      throw Error('남길 간격을 2~100 사이로 지정하세요.')
    next = selected.filter((_, i) => i % mode.every === 0 || (mode.keepLast !== false && i === count - 1))
    if (next.length === count) throw Error('현재 간격과 선택으로는 줄어드는 마커가 없습니다.')
  } else if (mode.kind === 'remove') next = []
  else throw Error('마커 편집 방식을 확인하세요.')
  const markers = points.slice(0, a).concat(next, points.slice(b))
  if (
    mode.kind === 'shift' &&
    ((a > 0 && next[0] <= points[a - 1]) || (b < points.length && next.at(-1)! >= points[b]))
  ) {
    markers.sort((x, y) => x - y)
    if (markers.some((f, i) => i > 0 && f === markers[i - 1]))
      throw Error('선택하지 않은 마커와 겹칩니다. 이동 거리를 바꾸세요.')
  }
  return { markers, count, removed: count - next.length, first: points[a], last: points[b - 1], next }
}
