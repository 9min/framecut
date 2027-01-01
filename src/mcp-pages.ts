import { schemas, summarize } from './commands.ts'
import type { Project } from './model.ts'
import type { z } from 'zod'

type ReadPage = z.infer<typeof schemas.editor_page>
type Pages = Partial<Record<ReadPage['section'], { total: number; nextOffset: number }>>
type View = { selectedIds: string[]; viewer: unknown }
function sourceMarks(view: unknown) {
  const marks = (view as { sourceMarks?: Record<string, unknown> } | null)?.sourceMarks
  return marks ? Object.entries(marks).map(([id, span]) => ({ id, span })) : []
}
// Limit serialized characters as well as item counts. A single keyframed
// clip can be much larger than hundreds of markers.
function prefix<T>(list: T[], offset: number, count: number, budget: number) {
  let i = offset
  for (; i < Math.min(list.length, offset + count); i++) {
    budget -= JSON.stringify(list[i]).length + 1
    if (budget < 0) break
  }
  return { items: list.slice(offset, i), total: list.length, nextOffset: i < list.length ? i : undefined }
}

export function contextSummary(p: Project, includeNotes = false, view?: View) {
  const data = summarize(p, includeNotes)
  const pages: Pages = {}
  function take<T>(section: ReadPage['section'], items: T[], limit = 100, cost = 12000) {
    const page = prefix(items, 0, limit, cost)
    if (page.nextOffset !== undefined) pages[section] = { total: page.total, nextOffset: page.nextOffset }
    return page.items
  }
  const summary = {
    ...data,
    clips: take('clips', data.clips, 100, 36000),
    markers: take('markers', data.markers, 500),
    assets: take('assets', data.assets),
    sequences: take('sequences', data.sequences),
    ...(data.notes ? { notes: take('notes', data.notes) } : {}),
    ...(data.looks ? { looks: take('looks', data.looks) } : {}),
    ...(data.colorPresets ? { colorPresets: take('colorPresets', data.colorPresets) } : {}),
  }
  let extra = {}
  if (view) {
    const { viewer, selectedIds } = view
    const marks = sourceMarks(viewer)
    const partial = take('sourceMarks', marks)
    extra = {
      selectedIds: take('selectedIds', selectedIds, 200),
      viewer:
        marks.length === partial.length
          ? viewer
          : {
              ...(viewer as object),
              sourceMarks: Object.fromEntries(partial.map(({ id, span }) => [id, span])),
            },
    }
  }
  return { ...summary, ...extra, ...(Object.keys(pages).length ? { pages } : {}) }
}

export function readPage(p: Project, request: ReadPage, view: View) {
  const { projectId, revision, previewId, section, range, matchIds, offset = 0, limit = 100 } = request
  if (!!previewId && (section === 'selectedIds' || section === 'sourceMarks'))
    throw Error('현재 편집기의 선택과 소스 표시만 조회할 수 있습니다.')
  let items: unknown[]
  if (section === 'sourceMarks') items = sourceMarks(view.viewer)
  else if (section === 'selectedIds') items = view.selectedIds
  else if (section === 'clips' || section === 'notes' || section === 'markers') items = p[section] ?? []
  else items = summarize(p)[section] ?? []
  if (range) {
    if (range.a >= range.b) throw Error('조회 범위의 시작과 끝을 확인하세요.')
    if (section === 'clips') items = p.clips.filter((c) => c.start < range.b && c.start + c.len > range.a)
    else if (section === 'markers') items = p.markers.filter((f) => f >= range.a && f < range.b)
    else if (section === 'notes')
      items = (p.notes ?? []).filter((n) => n.frame >= range.a && n.frame < range.b)
    else throw Error('프레임 구간은 클립, 마커와 메모 조회에 사용하세요.')
  }
  if (matchIds) {
    if (!['clips', 'assets', 'sequences', 'notes', 'looks'].includes(section))
      throw Error('이 항목은 ID로 조회할 수 없습니다.')
    const ids = new Set(matchIds)
    items = items.filter((item) => ids.has((item as { id: string }).id))
  }
  const page = prefix(items, offset, limit, 60000)
  if (page.nextOffset === offset) {
    // A single oversize item may still fit in a websocket message.
    const large = prefix(items, offset, 1, 360000)
    if (large.nextOffset === offset)
      throw Error('이 항목 하나가 전송 한도를 넘습니다. 다음 번호로 이동하세요.')
    return { projectId, revision, previewId, section, offset, ...large }
  }
  return { projectId, revision, previewId, section, offset, ...page }
}

export function selectionData(selection: string, ids: string[]) {
  return ids.length <= 500
    ? { selection, selectedIds: ids }
    : {
        selection,
        selectedIds: ids.slice(0, 500),
        pages: { selectedIds: { total: ids.length, nextOffset: 500 } },
      }
}
