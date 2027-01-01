import { sameKind, layout, rows as allRows } from './tracks.ts'
import type { Clip, Project } from './model.ts'

type Targets = { ids: string[] }
export type BatchEdit = Targets &
  (
    | { type: 'group' | 'ungroup' | 'discard' | 'duplicate' }
    | { type: 'move'; delta: number; rows?: number }
    | { type: 'enabled'; on: boolean }
    | { type: 'cutAll'; frame: number }
    | { type: 'tag'; color: 'mint' | 'blue' | 'pink' | 'orange' | 'purple' | 'none' }
  )
export function members(p: Project, ids: string[]) {
  if (!ids.length) return []
  if (ids.length === 1) {
    const c = p.clips.find((clip) => clip.id === ids[0])
    if (!c) return []
    return c.group ? p.clips.filter((clip) => clip.group === c.group) : [c]
  }
  const chosen = new Set(ids),
    groups = new Set<string>()
  for (const c of p.clips) if (c.group && chosen.has(c.id)) groups.add(c.group)
  return p.clips.filter((c) => chosen.has(c.id) || (c.group && groups.has(c.group)))
}
export function selected(p: Project, keys: string[]) {
  if (!keys.length) return []
  // Keep the explicit order, including the anchor, then add the remaining
  // group members in project order. Drop stale IDs after an edit or undo.
  const wanted = new Map<string, boolean>()
  for (const k of keys) wanted.set(k, false)
  const groups = new Set<string>()
  for (const c of p.clips) {
    if (!wanted.has(c.id)) continue
    wanted.set(c.id, true)
    if (c.group) groups.add(c.group)
  }
  const result: string[] = []
  for (const [id, found] of wanted) if (found) result.push(id)
  if (groups.size)
    for (const c of p.clips) {
      if (c.group && groups.has(c.group) && !wanted.has(c.id)) result.push(c.id)
    }
  return result
}
const finish = (c: Clip) => c.start + c.len
const uid = () => crypto.randomUUID()
export type TrackSelection = {
  direction: 'forward' | 'backward'
  lane?: Clip['lane']
  frame?: number
  clipId?: string
}
export function trackSelection(p: Project, query: TrackSelection, head: number) {
  if (query.frame !== undefined && query.clipId !== undefined)
    throw Error('클립과 위치 중 하나만 선택하세요.')
  const anchor = query.clipId === undefined ? undefined : p.clips.find((c) => c.id === query.clipId)
  if (query.clipId !== undefined && !anchor) throw Error('기준 클립을 찾을 수 없습니다.')
  if (query.lane !== undefined && !allRows(layout(p)).includes(query.lane))
    throw Error('트랙을 찾을 수 없습니다.')
  const back = query.direction === 'backward'
  const frame = anchor ? (back ? finish(anchor) : anchor.start) : (query.frame ?? head)
  // A linked group is indivisible. Crossing a locked row excludes its
  // unlocked companions too, even for single-row picks.
  const blocked = new Set<string>()
  const candidates: Clip[] = []
  for (const c of p.clips) {
    if (p.locks[c.lane]) {
      if (c.group) blocked.add(c.group)
      continue
    }
    if (query.lane !== undefined && query.lane !== c.lane) continue
    if (back ? finish(c) <= frame : c.start >= frame) candidates.push(c)
  }
  const keys: string[] = []
  for (const c of candidates) if (!c.group || !blocked.has(c.group)) keys.push(c.id)
  if (anchor && keys.includes(anchor.id)) keys.unshift(anchor.id)
  return { frame, keys: selected(p, keys) }
}
export function clones(source: Clip[], frame: number): Clip[] {
  const first = Math.min(...source.map((c) => c.start))
  const groups = new Map<string, string>()
  const replacements = new Map(source.map((c) => [c.id, uid()]))
  return source.map((c) => {
    if (c.group && !groups.has(c.group)) groups.set(c.group, uid())
    const target = c.exit && replacements.get(c.exit.target)
    return {
      ...c,
      id: replacements.get(c.id)!,
      exit: target && c.exit ? { ...c.exit, target } : undefined,
      group: c.group ? groups.get(c.group) : undefined,
      start: c.start - first + frame,
    }
  })
}
export function batch(p: Project, a: BatchEdit) {
  const clips = members(p, a.ids)
  const set = new Set(clips.map((c) => c.id))
  if (!clips.length || a.ids.some((k) => !set.has(k))) throw Error('선택한 클립을 찾을 수 없습니다.')
  const locked = clips.find((c) => p.locks[c.lane])
  if (locked) throw Error(locked.lane + ' 트랙이 잠겨 있어 전체 작업을 취소했습니다.')
  if (a.type === 'discard') return p.clips.filter((c) => !set.has(c.id))
  if (a.type === 'duplicate') {
    const lanes = new Set(clips.map((c) => c.lane))
    const end = p.clips.reduce((n, c) => (lanes.has(c.lane) ? Math.max(n, finish(c)) : n), 0)
    return [...p.clips, ...clones(clips, end)]
  }
  if (a.type === 'cutAll') {
    const targets = clips.filter((c) => a.frame > c.start && a.frame < finish(c))
    if (!targets.length) throw Error('클립 안에 재생 헤드를 놓으세요.')
    const ids = new Set(targets.map((c) => c.id))
    const rightGroups = new Map<string, string>()
    return p.clips.flatMap((c) => {
      if (!ids.has(c.id)) return [c]
      if (c.group && !rightGroups.has(c.group)) rightGroups.set(c.group, uid())
      const cut = a.frame - c.start
      return [
        { ...c, len: cut },
        {
          ...c,
          id: uid(),
          group: c.group ? rightGroups.get(c.group) : undefined,
          offset: c.offset + cut,
          start: a.frame,
          len: c.len - cut,
        },
      ]
    })
  }
  if (a.type === 'group' && clips.length < 2) throw Error('Shift를 누르고 클립을 두 개 이상 선택하세요.')
  if (a.type === 'ungroup' && !clips.some((c) => c.group)) throw Error('그룹으로 묶인 클립을 선택하세요.')
  const rows = a.type === 'move' && a.rows ? allRows(layout(p)) : undefined
  const group = a.type === 'group' ? uid() : undefined
  return p.clips.map((c) => {
    if (!set.has(c.id)) return c
    switch (a.type) {
      case 'enabled':
        return { ...c, disabled: !a.on }
      case 'tag':
        return { ...c, color: a.color === 'none' ? undefined : a.color }
      case 'move': {
        if (!rows || !a.rows) return { ...c, start: c.start + a.delta }
        const lane = rows[rows.indexOf(c.lane) + a.rows]
        if (!lane || !sameKind(lane, c.lane)) throw Error('이동할 같은 종류의 트랙이 없습니다.')
        if (p.locks[lane]) throw Error(lane + ' 트랙이 잠겨 있습니다.')
        return { ...c, start: c.start + a.delta, lane }
      }
      default:
        return { ...c, group }
    }
  })
}
