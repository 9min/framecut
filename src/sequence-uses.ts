import { duration, stop, type Project, type Clip } from './model.ts'
import { rootProject, type Timeline } from './sequences.ts'

export type SequenceUse = {
  clipId: string
  lane: Clip['lane']
  a: number
  b: number
  from: number
  to: number
  via: string[]
  hidden: boolean
}

// Intersect every ancestor trim. An instance inside a shared parent maps
// to a separate main timeline interval for each surviving placement.
export function sequenceUses(p: Project, sequence: string) {
  const root = rootProject(p)
  const all = new Map(root.sequences?.map((s) => [s.id, s]))
  const target = all.get(sequence)
  if (!target) throw Error('중첩 시퀀스를 찾을 수 없습니다.')
  const uses: SequenceUse[] = []
  function visit(
    t: Timeline,
    lo: number,
    hi: number,
    base: number,
    route: string[],
    hidden: boolean,
    top?: Clip,
  ) {
    for (const c of t.clips) {
      if (!c.sequence || c.start >= hi || stop(c) <= lo) continue
      const sub = all.get(c.sequence)
      if (!sub) continue
      const a = Math.max(c.start, lo),
        b = Math.min(stop(c), hi)
      const from = c.offset + a - c.start,
        to = from + b - a
      const muted = hidden || !!c.disabled || !!t.muted[c.lane]
      const placement = top ?? c
      const via = [...route, c.id]
      if (c.sequence === sequence) {
        uses.push({
          clipId: placement.id,
          lane: placement.lane,
          a: base + a,
          b: base + b,
          from,
          to,
          hidden: muted,
          via,
        })
      } else if (route.length < 7) visit(sub, from, to, base + c.start - c.offset, via, muted, placement)
    }
  }
  visit(root, 0, duration(root), 0, [], false)
  uses.sort((x, y) => x.a - y.a || x.lane.localeCompare(y.lane) || x.b - y.b)
  return { uses, name: target.name, frames: target.frames }
}

export function sequenceUsagePage(p: Project, sequence: string, frame?: number, offset = 0) {
  const { uses, name, frames } = sequenceUses(p, sequence)
  if (frame !== undefined && (!Number.isInteger(frame) || frame < 0 || frame >= frames))
    throw Error('시퀀스 안의 프레임을 선택하세요.')
  if (!Number.isInteger(offset) || offset < 0) throw Error('사용 위치 목록의 시작점을 확인하세요.')
  const hits = frame === undefined ? uses : uses.filter((x) => x.from <= frame && frame < x.to)
  return {
    sequence,
    name,
    frames,
    total: hits.length,
    uses: hits
      .slice(offset, offset + 100)
      .map((x) => ({ ...x, at: frame === undefined ? x.a : x.a + frame - x.from })),
  }
}
