import type { Project, Clip } from './model.ts'
import { rootProject, type Timeline } from './sequences.ts'
import { isVideo } from './tracks.ts'

export type SourceColorEdit = { type: 'sourceColor'; asset: string; name: string | null }
export function pictureId(c: Clip) {
  return isVideo(c.lane) && !c.adjustment && !c.sequence ? (c.visual?.id ?? c.asset) : ''
}

// Count definitions once, regardless of how many times a nested sequence
// is placed. A lock on a parent instance also protects what is visible in it.
export function sourceScope(p: Project, id: string) {
  const root = rootProject(p)
  const sequences = new Map((root.sequences ?? []).map((s) => [s.id, s]))
  const seen = new Map<string, boolean>()
  let count = 0,
    locked = '',
    timelines = 0
  function check(t: Timeline, label: string) {
    let used = false,
      direct = false
    for (const c of t.clips) {
      if (pictureId(c) === id) {
        count++
        direct = true
      } else if (!c.sequence || !child(c.sequence)) continue
      used = true
      if (!locked && t.locks[c.lane]) locked = label + ' · ' + c.lane
    }
    if (direct) timelines++
    return used
  }
  function child(key: string): boolean {
    if (seen.has(key)) return seen.get(key)!
    const s = sequences.get(key)
    seen.set(key, false)
    const active = !!s && check(s, s.name)
    seen.set(key, active)
    return active
  }
  check(root, '메인')
  for (const key of sequences.keys()) child(key)
  return { count, timelines, locked }
}
export function sourceColor(p: Project, a: SourceColorEdit) {
  const asset = p.assets.find((x) => x.id === a.asset)
  if (!asset || asset.kind === 'audio') throw Error('보정할 원본 영상이나 사진을 선택하세요.')
  const preset = a.name === null ? undefined : p.colorPresets?.find((v) => v.name === a.name)
  if (!preset && a.name !== null) throw Error('저장한 색상 프리셋을 확인하세요.')
  if (!preset && !asset.sourceColor) throw Error('이 원본에 적용된 보정이 없습니다.')
  const { locked } = sourceScope(p, asset.id)
  if (locked) throw Error(locked + ' 트랙이 잠겨 있어 원본 보정을 바꿀 수 없습니다.')
  // Presets are immutable snapshots. Replacing a swatch must never silently
  // change finished edits, or write a new original media file.
  return p.assets.map((x) => (x === asset ? { ...asset, sourceColor: preset } : x))
}
