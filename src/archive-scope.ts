import type { Project, Clip } from './model.ts'
import { rootProject } from './sequences.ts'
import type { Sources } from './media.ts'
import sizes from './demo-sizes.json' with { type: 'json' }
const bundled: Record<string, number> = sizes

// Preserve every way the cut can be played or recut. A disabled track,
// original audio and unselected camera angles all still belong to the edit.
export function timelineProject(project: Project): Project {
  const root = rootProject(project)
  const used = new Set<string>()
  const referenced = new Set<string>()
  const byId = new Map(root.sequences?.map((s) => [s.id, s]))
  function visit(clips: Clip[]) {
    for (const c of clips) {
      if (c.asset) used.add(c.asset)
      if (c.visual) used.add(c.visual.id)
      for (const a of c.rig ?? []) used.add(a.id)
      if (c.sequence && !referenced.has(c.sequence)) {
        const child = byId.get(c.sequence)
        if (!child) throw Error('중첩 시퀀스를 찾을 수 없습니다.')
        referenced.add(c.sequence)
        visit(child.clips)
      }
    }
  }
  visit(root.clips)
  return {
    ...root,
    assets: root.assets.filter((a) => used.has(a.id)),
    sequences: root.sequences?.filter((s) => referenced.has(s.id)),
  }
}
export function archivePlan(project: Project, files: Sources) {
  const timeline = timelineProject(project)
  const included = new Set(timeline.assets.map((a) => a.id))
  const omitted = project.assets.filter((a) => !included.has(a.id))
  const size = (a: Project['assets'][number]) => files[a.id]?.size ?? bundled[a.url ?? ''] ?? 0
  const bytes = (list: Project['assets']) => list.reduce((s, a) => s + size(a), 0)
  return {
    timeline,
    omitted,
    bytes: bytes(timeline.assets),
    saved: bytes(omitted),
    size,
  }
}
