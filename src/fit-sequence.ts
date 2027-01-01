import { duration, stop, validate, type Clip, type Project } from './model.ts'
import { childProject } from './sequences.ts'
import { members } from './selection.ts'

export type FitSequence = { type: 'fitSequence'; id: string; shift?: boolean }

// The definition preserves its high-water mark so other placements remain
// valid. Measure current timeline content without changing the shared source.
export function sequenceRemainder(p: Project, c: Clip) {
  const s = p.sequences?.find((x) => x.id === c.sequence)
  if (!s) throw Error('중첩 시퀀스 배치를 선택하세요.')
  return duration(childProject(p, s)) - c.offset
}

export function fitSequence(p: Project, op: FitSequence) {
  const c = p.clips.find((x) => x.id === op.id)
  if (!c?.sequence) throw Error('중첩 시퀀스 배치를 선택하세요.')
  if (op.shift !== undefined && typeof op.shift !== 'boolean') throw Error('뒤 컷 이동 여부를 확인하세요.')
  if (p.locks[c.lane]) throw Error(c.lane + ' 트랙의 잠금을 먼저 해제하세요.')
  if (c.group) throw Error('클립 묶음을 먼저 해제하세요.')
  const len = sequenceRemainder(p, c)
  if (len <= 0) throw Error('잘라낸 시작점 뒤에 내부 클립이 없습니다.')
  const delta = len - c.len
  if (!delta) throw Error('이미 내부 편집 끝에 맞습니다.')
  const tail = p.clips.filter((x) => x.lane === c.lane && x.start >= stop(c))
  if (!op.shift && c.exit) throw Error('영상 전환을 유지하려면 뒤 컷도 함께 이동하세요.')
  if (!op.shift && tail.some((x) => x.start < c.start + len))
    throw Error('뒤 클립에 닿습니다. 뒤 컷도 함께 이동하세요.')
  const moved = op.shift
    ? members(
        p,
        tail.map((x) => x.id),
      )
    : []
  const ids = new Set(moved.map((x) => x.id))
  for (const x of moved) {
    if (p.locks[x.lane]) throw Error('연결된 ' + x.lane + ' 트랙이 잠겨 있습니다.')
    if (x.start < stop(c)) throw Error('이동할 묶음이 편집 경계보다 먼저 시작합니다.')
  }
  for (const x of p.clips) {
    if (!x.exit) continue
    if ((x === c || x.exit.target === c.id) && x.exit.frames > len)
      throw Error('줄인 구간보다 영상 전환이 깁니다. 전환 길이를 먼저 조절하세요.')
    if (x !== c && ids.has(x.id) !== ids.has(x.exit.target))
      throw Error('연결된 영상 전환이 끊어집니다. 대상 묶음을 확인하세요.')
  }
  const anchored = c.fadeOut?.b === c.offset + c.len
  const fadeOut = anchored ? { ...c.fadeOut!, a: c.fadeOut!.a + delta, b: c.fadeOut!.b + delta } : c.fadeOut
  if (anchored && fadeOut!.a < c.offset && c.fadeOut!.a >= c.offset)
    throw Error('줄인 구간에 맞춰 페이드 아웃을 먼저 줄이세요.')
  const clips = p.clips.map((x) =>
    x === c ? { ...c, len, fadeOut } : ids.has(x.id) ? { ...x, start: x.start + delta } : x,
  )
  const project = validate({ ...p, clips })
  const lanes = [...new Set(moved.map((x) => x.lane))]
  return { project, c, len, delta, moved: moved.length, lanes, anchored }
}
