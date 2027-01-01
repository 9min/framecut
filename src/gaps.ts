import { stop, tc, validate, type Lane, type Project, type Range } from './model.ts'
import { layout, rows } from './tracks.ts'

export type CloseGaps = {
  type: 'closeGaps'
  lanes?: Lane[]
  frame?: number
  range?: Range
  maxFrames?: number
  includeStart?: boolean
}

type Gap = Range & { removed: number }
// Translate a point through all earlier gaps. An annotation inside a
// removed gap stays at the join and can be relocated by its author.
export function shiftPosition(gaps: Gap[], f: number) {
  let lo = 0,
    hi = gaps.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (gaps[mid].a <= f) lo = mid + 1
    else hi = mid
  }
  const gap = gaps[lo - 1]
  return !gap ? f : Math.max(gap.b, f) - gap.removed
}
export function closeGaps(p: Project, op: CloseGaps) {
  const all = rows(layout(p))
  const lanes = new Set(op.lanes ?? all)
  if (!lanes.size || lanes.size !== (op.lanes ?? all).length || [...lanes].some((l) => !all.includes(l)))
    throw Error('빈 구간을 찾을 트랙을 확인하세요.')
  const whole = lanes.size === all.length
  const { frame, range, maxFrames } = op
  const valid = (x: number) => Number.isSafeInteger(x) && x >= 0
  if (
    (frame !== undefined && (!valid(frame) || range !== undefined)) ||
    (range && (!valid(range.a) || !valid(range.b) || range.a >= range.b)) ||
    (maxFrames !== undefined && (!valid(maxFrames) || maxFrames < 1))
  )
    throw Error('빈 구간 검색 범위를 확인하세요.')
  const sources = p.clips.filter((c) => lanes.has(c.lane)).sort((x, y) => x.start - y.start)
  const gaps: Gap[] = []
  let end = 0,
    removed = 0
  // The union includes hidden, muted and disabled material. Even a single
  // frame of a title or an audio tail prevents shortening that interval.
  for (const c of sources) {
    const b = c.start
    if (
      b > end &&
      (end > 0 || op.includeStart !== false) &&
      (frame === undefined || (frame >= end && frame < b)) &&
      (!range || (end >= range.a && b <= range.b)) &&
      (maxFrames === undefined || b - end <= maxFrames)
    ) {
      removed += b - end
      gaps.push({ a: end, b, removed })
    }
    end = Math.max(end, stop(c))
  }
  if (!gaps.length)
    throw Error(
      frame === undefined
        ? '선택한 트랙이 동시에 비는 구간이 없습니다.'
        : '재생 헤드를 빈 구간 안에 놓으세요.',
    )
  let moved = 0
  const groups = new Map<string, number>()
  const clips = p.clips.map((c) => {
    const start = lanes.has(c.lane) ? shiftPosition(gaps, c.start) : c.start
    const delta = c.start - start
    if (c.group) {
      const seen = groups.get(c.group)
      if (seen !== undefined && delta !== seen)
        throw Error('그룹 안의 간격이 달라집니다. 함께 움직이는 트랙을 선택하거나 그룹을 먼저 해제하세요.')
      groups.set(c.group, delta)
    }
    if (!delta) return c
    if (p.locks[c.lane]) throw Error(c.lane + ' 트랙이 잠겨 있습니다.')
    if (!op.lanes && p.tracks?.sync?.[c.lane]?.ripple === false)
      throw Error(c.lane + ' 트랙의 리플 동기화를 켜거나 이동할 트랙을 직접 고르세요.')
    moved++
    return { ...c, start }
  })
  const next: Project = { ...p, clips }
  if (whole) {
    next.markers = [...new Set(p.markers.map((f) => shiftPosition(gaps, f)))]
    if (p.notes)
      next.notes = p.notes.map((n) => {
        const frame = shiftPosition(gaps, n.frame)
        const inside = shiftPosition(gaps, n.frame + 1) === frame
        if (inside) return { ...n, frame, displaced: true }
        return frame === n.frame ? n : { ...n, frame }
      })
  }
  validate(next)
  const change =
    '빈 구간 닫기 · ' +
    (whole ? '전체 트랙' : [...lanes].join(' · ')) +
    ' · ' +
    gaps.length +
    '곳 · ' +
    removed +
    '프레임 · ' +
    moved +
    '개 클립 이동\n' +
    (whole ? '마커와 검토 메모도 이동' : '나머지 트랙과 마커·검토 메모 위치 유지') +
    '\n' +
    gaps
      .slice(0, 5)
      .map((g) => tc(g.a) + ' – ' + tc(g.b))
      .join('\n') +
    (gaps.length > 5 ? ' 외 ' + (gaps.length - 5) + '곳' : '')
  return { project: next, change, gaps, removed, moved, whole }
}
