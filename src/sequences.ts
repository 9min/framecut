import { clip, duration, id, stop, type Clip, type Project } from './model.ts'
import { changeTracks, isVideo, layout, nextLane, textRows, isAudio, type videos } from './tracks.ts'
import { members } from './selection.ts'
import { flat } from './mixer.ts'

export type Timeline = Pick<Project, 'clips' | 'tracks' | 'mixer' | 'locks' | 'muted' | 'markers' | 'notes'>
export type Sequence = Timeline & { id: string; name: string; frames: number }
export type Focus = { root: Timeline; path: { via: string; seq: string }[] }
export type PlaceSequence = {
  type: 'placeSequence'
  sequence: string
  frame: number
  lane: (typeof videos)[number]
  range?: { a: number; b: number }
  mode?: 'add' | 'insert' | 'overwrite'
}
export type SequenceEdit =
  | { type: 'nest'; ids: string[]; name?: string }
  | { type: 'independentSequence'; id: string; name?: string }
  | { type: 'openSequence'; id: string }
  | { type: 'closeSequence'; depth?: number }
  | PlaceSequence

function timeline({ clips, tracks, mixer, locks, muted, markers, notes }: Timeline): Timeline {
  return { clips, tracks, mixer, locks, muted, markers, notes }
}
export function definitions(p: Project) {
  const active = p.focus?.path.at(-1)?.seq
  const items = p.sequences ?? []
  return active
    ? items.map((s) =>
        s.id === active ? { ...s, ...timeline(p), frames: Math.max(s.frames, duration(p)) } : s,
      )
    : items
}
export function childProject(p: Project, seq: Sequence): Project {
  return { ...p, ...timeline(seq), focus: undefined }
}
export function rootProject(p: Project): Project {
  return p.focus ? { ...p, ...timeline(p.focus.root), sequences: definitions(p), focus: undefined } : p
}

export function checkSequenceClip(p: Project, c: Clip) {
  const seq = p.sequences?.find((s) => s.id === c.sequence)
  if (
    !seq ||
    !isVideo(c.lane) ||
    c.asset !== '' ||
    c.clock ||
    c.visual ||
    c.offset + c.len > seq.frames ||
    typeof c.text !== 'string' ||
    !c.text.trim()
  )
    throw Error('중첩 시퀀스의 길이·트랙을 확인하세요. 배속은 내부 클립에서 편집하세요.')
}
export function validateSequences(p: Project, verify: (q: Project) => void) {
  if (!p.sequences && !p.focus) return
  if (
    !Array.isArray(p.sequences) ||
    p.sequences.some(
      (s) =>
        !s ||
        !s.id ||
        typeof s.id !== 'string' ||
        typeof s.name !== 'string' ||
        !s.name.trim() ||
        s.name.length > 80 ||
        !Array.isArray(s.clips) ||
        !Array.isArray(s.markers) ||
        !Number.isSafeInteger(s.frames) ||
        s.frames < 1,
    )
  )
    throw Error('중첩 시퀀스 정보를 확인하세요.')
  const items = definitions(p)
  const registry = new Map(items.map((s) => [s.id, s]))
  if (registry.size !== items.length) throw Error('시퀀스 ID가 중복됩니다.')
  const root = rootProject(p)
  if (p.focus) {
    let parent = root
    if (!p.focus.path.length) throw Error('편집 경로가 비어 있습니다.')
    for (const { via, seq } of p.focus.path) {
      const child = registry.get(seq)
      if (!child || !parent.clips.some((c) => c.id === via && c.sequence === seq))
        throw Error('상위 시퀀스 경로를 확인하세요.')
      parent = childProject(p, child)
    }
    verify(root)
  }
  // Count expanded clips as well as depth. A small graph with many repeated
  // references may otherwise request an unbounded number of decoders.
  const seen = new Set<string>()
  const counts = new Map<string, { height: number; cost: number }>()
  function walk(t: Timeline, depth: number) {
    if (depth > 8) throw Error('중첩은 8단계까지 지원합니다.')
    let height = 0,
      cost = t.clips.length
    for (const c of t.clips) {
      if (!c.sequence) continue
      const s = registry.get(c.sequence)
      if (!s || seen.has(s.id)) throw Error('순환하거나 누락된 시퀀스 참조입니다.')
      let info = counts.get(s.id)
      if (!info) {
        seen.add(s.id)
        info = walk(s, depth + 1)
        seen.delete(s.id)
        counts.set(s.id, info)
      }
      height = Math.max(height, info.height + 1)
      cost += info.cost
      if (height > 8 || cost > 100000) throw Error('시퀀스 중첩 깊이나 전체 클립 수를 줄이세요.')
    }
    return { height, cost }
  }
  walk(root, 0)
  for (const s of items) {
    const q = childProject(root, s)
    if (duration(q) > s.frames) throw Error('중첩 시퀀스의 원본 길이를 확인하세요.')
    verify(q)
    if (!counts.has(s.id)) walk(s, 1)
  }
}
function instance(s: Sequence, start: number, lane: (typeof videos)[number]): Clip {
  return { ...clip(undefined, start, lane), sequence: s.id, text: s.name, len: s.frames, y: 0, color: 'blue' }
}
export function copyName(used: Set<string>, base: string) {
  for (let n = 1; ; n++) {
    const suffix = ' 사본' + (n === 1 ? '' : ' ' + n)
    const name = base.slice(0, 80 - suffix.length).trimEnd() + suffix
    if (!used.has(name)) return name
  }
}
export function independentTarget(p: Project, clipId: string, requested?: string) {
  const entry = p.clips.find((c) => c.id === clipId)
  const registry = new Map(definitions(p).map((s) => [s.id, s]))
  const source = entry?.sequence && registry.get(entry.sequence)
  if (!entry || !source) throw Error('독립시킬 중첩 시퀀스 클립을 선택하세요.')
  if (p.locks[entry.lane]) throw Error('트랙 잠금을 먼저 해제하세요.')
  const used = new Set([...registry.values()].map((s) => s.name))
  const name = requested === undefined ? copyName(used, source.name) : requested.trim()
  if (!name || name.length > 80) throw Error('새 시퀀스 이름을 1~80자로 입력하세요.')
  if (used.has(name)) throw Error('사용 중인 시퀀스 이름입니다.')
  return { entry, source, name, used, registry }
}
function independent(p: Project, a: Extract<SequenceEdit, { type: 'independentSequence' }>): Project {
  const { entry, source, name, used, registry } = independentTarget(p, a.id, a.name)
  const { result, copies } = copySequence(source, name, used, registry)
  return {
    ...p,
    sequences: [...registry.values(), ...copies.values()],
    clips: p.clips.map((c) => (c === entry ? { ...entry, sequence: result.id, text: result.name } : c)),
  }
}
export function copySequence(
  source: Sequence,
  name: string,
  used: Set<string>,
  registry: Map<string, Sequence>,
) {
  // Copy each definition once. References shared within the new branch
  // stay linked to each other, never back to the source branch.
  const copies = new Map<string, Sequence>()
  function duplicate(original: Sequence): Sequence {
    const saved = copies.get(original.id)
    if (saved) return saved
    const label = original === source ? name : copyName(used, original.name)
    used.add(label)
    const next = { ...original, id: id(), name: label }
    copies.set(original.id, next)
    const clipIds = new Map(original.clips.map((c) => [c.id, id()]))
    const groups = new Map<string, string>()
    next.clips = original.clips.map((c) => {
      if (c.group && !groups.has(c.group)) groups.set(c.group, id())
      const sub = c.sequence ? duplicate(registry.get(c.sequence)!) : undefined
      return {
        ...c,
        id: clipIds.get(c.id)!,
        group: c.group ? groups.get(c.group) : undefined,
        exit: c.exit ? { ...c.exit, target: clipIds.get(c.exit.target)! } : undefined,
        sequence: sub?.id,
        text: sub?.name ?? c.text,
      }
    })
    return next
  }
  const result = duplicate(source)
  return { result, copies }
}
// Each level stores the placement we entered through. A shared sequence can
// occur many times in its parent with different offsets and trims.
function placement(p: Project, level: number) {
  const focus = p.focus!
  const step = focus.path[level]
  const sequence = level ? p.sequences?.find((s) => s.id === focus.path[level - 1].seq) : undefined
  const clips = (sequence ?? focus.root).clips
  const via = clips.find((c) => c.id === step.via && c.sequence === step.seq)
  if (!via) throw Error('중첩 시퀀스의 배치를 찾을 수 없습니다.')
  return { via, name: sequence?.name ?? p.title }
}

export function parentPositions(p: Project, head: number) {
  const rows = []
  for (let depth = (p.focus?.path.length ?? 0) - 1; depth >= 0; depth--) {
    const { via, name } = placement(p, depth)
    const relative = head - via.offset
    const edge = relative < 0 ? 'start' : relative >= via.len ? 'end' : undefined
    head = via.start + Math.max(0, Math.min(via.len - 1, relative))
    rows.unshift({ depth, name, head, selection: via.id, edge })
  }
  return rows
}
export function sequenceView(before: Project, after: Project, head: number) {
  if (before.id !== after.id || before.focus === after.focus) return
  const a = before.focus?.path ?? [],
    b = after.focus?.path ?? []
  let common = 0
  while (
    common < a.length &&
    common < b.length &&
    a[common].via === b[common].via &&
    a[common].seq === b[common].seq
  )
    common++
  if (common === a.length && common === b.length) return
  if (common < a.length) {
    const parent = parentPositions(before, head)[common]
    if (common === b.length) return { head: parent.head, selection: parent.selection }
    head = parent.head
  }
  for (let depth = common; depth < b.length; depth++) {
    const { via } = placement(after, depth)
    head = via.offset + Math.max(0, Math.min(via.len - 1, head - via.start))
  }
  return { head, selection: '' }
}
export function sequencePlacement(p: Project, a: PlaceSequence) {
  const items = p.sequences ?? []
  const path = p.focus?.path ?? []
  const s = items.find((x) => x.id === a.sequence)
  if (!s || !isVideo(a.lane) || p.locks[a.lane] || !layout(p).order.includes(a.lane))
    throw Error('사용할 시퀀스와 잠기지 않은 영상 트랙을 확인하세요.')
  if (path.some((x) => x.seq === s.id)) throw Error('현재 시퀀스나 상위 시퀀스를 넣으면 순환합니다.')
  const { a: from, b: to } = a.range === undefined ? { a: 0, b: s.frames } : a.range
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to <= from || to > s.frames)
    throw Error('시퀀스 범위 안에서 한 프레임 이상 선택하세요.')
  if (
    !Number.isInteger(a.frame) ||
    a.frame < 0 ||
    (a.mode !== undefined && !['add', 'insert', 'overwrite'].includes(a.mode))
  )
    throw Error('시퀀스 배치 방법과 위치를 확인하세요.')
  const incoming = { ...instance(s, a.frame, a.lane), offset: from, len: to - from }
  return { type: 'place' as const, mode: a.mode ?? 'add', clip: incoming }
}

export function sequenceEdit(p: Project, a: Exclude<SequenceEdit, PlaceSequence>): Project {
  if (a.type === 'independentSequence') return independent(p, a)
  const items = definitions(p)
  const path = p.focus?.path ?? []
  if (a.type === 'openSequence') {
    const c = p.clips.find((x) => x.id === a.id)
    const seq = items.find((s) => s.id === c?.sequence)
    if (!c || !seq) throw Error('중첩 시퀀스 클립을 선택하세요.')
    if (p.locks[c.lane]) throw Error('트랙 잠금을 해제하세요.')
    return {
      ...p,
      ...timeline(seq),
      sequences: items,
      focus: { root: p.focus?.root ?? timeline(p), path: [...path, { via: c.id, seq: seq.id }] },
    }
  }
  if (a.type === 'closeSequence') {
    if (!p.focus) throw Error('이미 메인 시퀀스입니다.')
    const depth = a.depth ?? path.length - 1
    if (!Number.isInteger(depth) || depth < 0 || depth >= path.length)
      throw Error('현재보다 위에 있는 시퀀스를 선택하세요.')
    const next = path.slice(0, depth)
    const parent = next.length ? items.find((s) => s.id === next.at(-1)!.seq)! : p.focus.root
    return {
      ...p,
      ...timeline(parent),
      sequences: items,
      focus: next.length ? { root: p.focus.root, path: next } : undefined,
    }
  }
  const name = a.name?.trim() ?? '시퀀스 ' + String(items.length + 1).padStart(2, '0')
  const selected = members(p, a.ids)
  const keys = new Set(selected.map((c) => c.id))
  const tracks = layout(p)
  const used = new Set(selected.map((c) => c.lane))
  const chosen = tracks.order.filter(isVideo).filter((l) => used.has(l))
  if (
    !chosen.length ||
    !selected.some((c) => isVideo(c.lane) && !c.adjustment) ||
    a.ids.some((k) => !keys.has(k))
  )
    throw Error('영상 트랙의 클립을 하나 이상 선택하세요.')
  if (selected.some((c) => p.locks[c.lane])) throw Error('선택한 트랙의 잠금을 해제하세요.')
  if (p.clips.some((c) => c.exit && keys.has(c.id) !== keys.has(c.exit.target)))
    throw Error('전환 양쪽의 클립을 함께 선택하세요.')
  const first = Math.min(...selected.map((c) => c.start)),
    end = Math.max(...selected.map(stop))
  const rest = p.clips.filter((c) => !keys.has(c.id))
  const order = [...textRows(tracks), ...tracks.order.filter(isVideo)]
  const top = chosen[0],
    lo = order.indexOf(chosen.at(-1)!)
  const hi = order.findIndex((l) => used.has(l))
  if (
    rest.some(
      (c) =>
        !isAudio(c.lane) &&
        c.start < end &&
        stop(c) > first &&
        order.indexOf(c.lane) >= hi &&
        order.indexOf(c.lane) <= lo,
    )
  )
    throw Error('선택 범위 중간에 다른 영상이 있습니다. 같은 구간을 함께 선택하세요.')
  if (p.mixer && Object.values(p.mixer).some((x) => x.solo)) throw Error('솔로를 해제하고 중첩하세요.')
  if (p.sequences?.some((s) => s.name === name)) throw Error('다른 시퀀스 이름을 입력하세요.')
  const mixer = p.mixer ? { ...p.mixer } : undefined
  if (mixer) delete mixer.master
  const seq: Sequence = {
    id: id(),
    name,
    frames: end - first,
    tracks,
    locks: {},
    muted: p.muted,
    mixer,
    markers: [],
    clips: selected.map((c) => ({ ...c, start: c.start - first })),
  }
  let lane = top,
    q = p
  const bus = p.mixer?.[top] ?? flat
  // The child retains each original strip. Route it through a neutral strip
  // before the single parent master, without applying a track gain twice.
  if (bus.gain || bus.balance || bus.mute || p.muted[top]) {
    const free = nextLane(p, 'video')
    if (!isVideo(free)) throw Error('중첩 음량을 유지할 빈 영상 트랙이 필요합니다.')
    q = changeTracks(p, { type: 'track', lane: free, action: 'add' })
    const order = tracks.order.slice()
    order.splice(order.indexOf(top), 0, free)
    q.tracks = { ...tracks, order }
    lane = free
  }
  return { ...q, sequences: [...items, seq], clips: [...rest, instance(seq, first, lane)] }
}
export function mediaIds(
  p: Project,
  clips = p.clips,
  registry?: { sequences: Set<string>; cameras: Set<string> },
) {
  const ids = new Set<string>(),
    seen = new Set<string>()
  function add(list: Clip[]) {
    for (const c of list) {
      if (c.asset) ids.add(c.asset)
      if (c.visual) ids.add(c.visual.id)
      if (registry && c.rig) for (const angle of c.rig) registry.cameras.add(angle.id)
      if (c.sequence && !seen.has(c.sequence)) {
        seen.add(c.sequence)
        registry?.sequences.add(c.sequence)
        const seq = p.sequences?.find((s) => s.id === c.sequence)
        if (seq) add(seq.clips)
      }
    }
  }
  add(clips)
  return ids
}
