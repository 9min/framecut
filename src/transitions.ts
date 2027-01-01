import { cameraSpan } from './camera-time.ts'
import { isVideo } from './tracks.ts'
import type { Clip, Project } from './model.ts'
export const transitionKinds = ['dissolve', 'black', 'white', 'wipe', 'wipeRight'] as const
export const transitionNames = {
  dissolve: '크로스 디졸브',
  black: '검정 딥',
  white: '흰색 딥',
  wipe: '오른쪽 와이프',
  wipeRight: '왼쪽 와이프',
}
export type Effect = (typeof transitionKinds)[number]
export type Exit = { kind: Effect; frames: number; target: string }
export type TransitionEdit = { type: 'transition'; id: string; kind: Effect | 'none'; frames?: number }
export const neighbour = (p: Project, c: Clip) =>
  p.clips.find((x) => x.lane === c.lane && x.start === c.start + c.len)
export function transitionIssue(c: Clip, next?: Clip) {
  if (c.adjustment || next?.adjustment) return '조정 레이어 대신 영상이나 사진 두 개를 이어 붙이세요.'
  return ''
}
export function exitEdit(p: Project, c: Clip, a: TransitionEdit): Exit | undefined {
  if (a.kind === 'none') return
  const next = neighbour(p, c)
  const issue = transitionIssue(c, next)
  if (issue) throw Error(issue)
  if (!next || !isVideo(c.lane)) throw Error('같은 영상 트랙에 두 클립을 붙여 주세요.')
  const limit = Math.min(150, c.len, next.len)
  const frames = a.frames ?? Math.min(18, limit)
  if (!Number.isInteger(frames) || frames < 2 || frames > limit)
    throw Error('두 클립 길이 안에서 2~' + limit + '프레임으로 설정하세요.')
  return { kind: a.kind, frames, target: next.id }
}
export function validateExit(c: Clip) {
  const e = c.exit
  if (e === undefined) return
  if (
    !e ||
    !isVideo(c.lane) ||
    !transitionKinds.includes(e.kind) ||
    !Number.isInteger(e.frames) ||
    e.frames < 2 ||
    e.frames > 150 ||
    typeof e.target !== 'string'
  )
    throw Error('영상 전환 정보를 확인하세요.')
}
// Early v1 imports gave clips new IDs but left archived transition targets
// unchanged. Only repair dangling IDs at an exact same-lane edit point.
export function reconnectExits(p: Project) {
  if (!p.clips.some((c) => c.exit)) return p
  const known = new Set(p.clips.map((c) => c.id))
  const start = new Map(p.clips.map((c) => [c.lane + ':' + c.start, c]))
  const clips = p.clips.map((c) => {
    if (!c.exit || known.has(c.exit.target)) return c
    const right = start.get(c.lane + ':' + (c.start + c.len))
    if (!right || c.exit.frames > Math.min(c.len, right.len)) return c
    return { ...c, exit: { ...c.exit, target: right.id } }
  })
  return { ...p, clips }
}
export function normalizeExits(p: Project) {
  if (!p.clips.some((x) => x.exit)) return
  const index = new Map(p.clips.map((c) => [c.id, c]))
  p.clips = p.clips.map((c) => {
    if (!c.exit) return c
    const x = index.get(c.exit.target)
    if (!x || x.lane !== c.lane || c.start + c.len !== x.start) return { ...c, exit: undefined }
    const frames = Math.min(c.len, x.len, c.exit.frames)
    return frames === c.exit.frames ? c : { ...c, exit: frames >= 2 ? { ...c.exit, frames } : undefined }
  })
}
export type Seam = {
  kind: Effect
  start: number
  end: number
  cut: number
  left: Clip
  right: Clip
  lead: Clip
  tail: Clip
}
export function seams(p: Project, first: number, end: number, clips = p.clips) {
  const byClip = new Map<Clip, { before?: Seam; after?: Seam }>()
  if (!clips.some((c) => c.exit)) return byClip
  const byId = new Map(clips.map((c) => [c.id, c]))
  for (const left of clips) {
    const e = left.exit
    if (!e || left.disabled || p.muted[left.lane]) continue
    const right = byId.get(e.target),
      cut = left.start + left.len
    if (!right || right.disabled || right.lane !== left.lane || right.start !== cut) continue
    const pre = Math.floor(e.frames / 2),
      post = e.frames - pre
    const start = cut - pre
    if (cut + post <= first || start >= end) continue
    const seam: Seam = {
      kind: e.kind,
      start,
      cut,
      end: cut + post,
      left,
      right,
      lead: { ...right, offset: right.offset - pre, start, len: pre },
      tail: { ...left, offset: left.offset + left.len, start: cut, len: post },
    }
    byClip.set(left, { ...byClip.get(left), after: seam })
    byClip.set(right, { ...byClip.get(right), before: seam })
  }
  return byClip
}
export function repeats(p: Project, left: Clip, right: Clip, frames: number) {
  function available(c: Clip, before: boolean) {
    if (c.sequence) {
      const seq = p.sequences?.find((s) => s.id === c.sequence)
      return before ? c.offset : (seq?.frames ?? 0) - c.offset - c.len
    }
    const a = p.assets.find((a) => a.id === (c.visual?.id || c.asset))!
    if (a.kind === 'image') return Infinity
    if (c.visual?.drift) {
      const limit = cameraSpan(c.visual, c.offset - frames, c.offset + c.len + frames, a.frames)
      return before ? c.offset - limit.a : limit.b - c.offset - c.len
    }
    const offset = c.offset + (c.visual?.delta || 0)
    return before ? offset : (!c.visual && c.clock ? c.clock.duration : a.frames) - offset - c.len
  }
  return (
    Math.max(0, Math.floor(frames / 2) - available(right, true)) +
    Math.max(0, Math.ceil(frames / 2) - available(left, false))
  )
}
