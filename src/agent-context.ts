import { agentInput, type ChatTurn } from './agent-input.ts'
import { summarize } from './commands.ts'
import { duration, FPS, stop, type Project, type Range } from './model.ts'

export type Detail = 'auto' | 'all' | 'selected' | 'range' | 'nearby' | 'frame'

type Request = {
  project: Project
  prompt: string
  history?: ChatTurn[]
  includeNotes: boolean
  head: number
  selection: string
  selectedIds: string[]
  range?: Range
}
const limit = 120000

function contains(spans: Range[]) {
  const ranges: Range[] = []
  for (const s of spans.sort((x, y) => x.a - y.a)) {
    const last = ranges.at(-1)
    if (last && last.b >= s.a) last.b = Math.max(last.b, s.b)
    else ranges.push({ ...s })
  }
  return (f: number) => {
    let l = 0,
      r = ranges.length
    while (l < r) {
      const m = (l + r) >>> 1
      if (ranges[m].a <= f) l = m + 1
      else r = m
    }
    return l > 0 && f < ranges[l - 1].b
  }
}

function scoped(request: Request, mode: Exclude<Detail, 'auto'>) {
  const { project: p, includeNotes, head, selection, range, selectedIds } = request
  if (mode === 'all') return { ...summarize(p, includeNotes), head, selection, selectedIds, range }
  const end = duration(p)
  const f = Math.max(0, Math.min(head, end - 1))
  const radius = mode === 'nearby' ? 10 * FPS : 0
  const window =
    mode === 'selected'
      ? undefined
      : mode === 'range'
        ? range
        : { a: Math.max(0, f - radius), b: Math.min(end, f + radius + 1) }
  if (mode === 'range' && (!window || window.a < 0 || window.b <= window.a || window.b > end))
    throw Error('먼저 IN과 OUT을 지정하세요.')
  const selected = new Set(selectedIds)
  const clips = p.clips.filter((c) =>
    window ? c.start < window.b && stop(c) > window.a : selected.has(c.id),
  )
  if (mode === 'selected' && !clips.length) throw Error('전송할 컷을 먼저 선택하세요.')
  const visible = new Set(clips.map((c) => c.id))
  const media = new Set<string>(),
    looks = new Set<string>(),
    sequences = new Set<string>()
  for (const c of clips) {
    if (c.asset) media.add(c.asset)
    if (c.visual) media.add(c.visual.id)
    for (const camera of c.rig ?? []) media.add(camera.id)
    if (c.grade?.look) looks.add(c.grade.look)
    if (c.sequence) sequences.add(c.sequence)
  }
  const containsFrame = contains(window ? [window] : clips.map((c) => ({ a: c.start, b: stop(c) })))
  const assets = p.assets.filter((a) => media.has(a.id))
  for (const a of assets) if (a.sourceColor?.lut) looks.add(a.sourceColor.lut.look)
  // Preserve full duration, tracks and current sequence identity. A filtered
  // view must never look like a shorter project to a planning model.
  const base = summarize(p, false)
  for (const key of base.path ?? []) sequences.add(key)
  const markers = p.markers.filter(containsFrame)
  return {
    ...base,
    head,
    range,
    clips,
    markers,
    selection: visible.has(selection) ? selection : '',
    selectedIds: selectedIds.filter((id) => visible.has(id)),
    assets: base.assets.filter((a) => media.has(a.id)),
    sequences: base.sequences.filter((s) => sequences.has(s.id)),
    colorPresets: undefined,
    looks: base.looks?.filter((l) => looks.has(l.id)),
    ...(includeNotes ? { notes: (p.notes ?? []).filter((n) => containsFrame(n.frame)) } : {}),
    partial: { mode, window, clips: p.clips.length, assets: p.assets.length, markers: p.markers.length },
  }
}

// A request can be narrowed only before consent. Never cut a JSON string or
// silently omit markers or captions from the selected scope.
export function prepareAgent(request: Request, detail: Detail) {
  const { project: p, prompt, history } = request
  const modes: Exclude<Detail, 'auto'>[] =
    detail !== 'auto'
      ? [detail]
      : ['all', ...(request.selectedIds.length ? ['selected' as const] : []), 'nearby', 'frame']
  for (const mode of modes) {
    // Skip validation of payloads the adapter could not accept even at
    // minimum JSON field lengths. Keep the editor responsive on long edits.
    if (mode === 'all' && (p.clips.length > 1200 || p.assets.length > 2000 || p.markers.length > 60000))
      continue
    const project = scoped(request, mode)
    if (project.clips.length > 1200 || project.assets.length > 2000 || project.markers.length > 60000)
      continue
    const parsed = agentInput.safeParse({ prompt, history, project })
    if (!parsed.success) throw Error('편집 정보와 지시를 확인하세요.')
    const json = JSON.stringify(parsed.data)
    if (json.length > limit) continue
    return {
      json,
      mode,
      summary: {
        clips: project.clips.length,
        assets: project.assets.length,
        markers: project.markers.length,
        notes: project.notes?.length,
      },
    }
  }
  throw Error('전송할 정보가 12만 자를 넘습니다. 더 짧은 IN·OUT 구간이나 재생 위치 한 프레임을 선택하세요.')
}
