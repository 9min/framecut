import type { Project, Clip } from './model.ts'
import { rootProject, type Timeline } from './sequences.ts'
import { isVideo } from './tracks.ts'
import { capturePreset, colorKeys, type ColorPreset } from './color-presets.ts'
import { hasTone, neutralTone } from './tone.ts'

export type SourceColorEdit = { type: 'sourceColor'; asset: string; name: string | null; moveFrom?: string }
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
// Moving a matching correction keeps one color pass on the chosen clip.
// Keying or pixelating in a separate pass could change the rendered mask.
export function canMoveColor(c: Clip, preset: ColorPreset) {
  if (c.grade?.chroma || c.grade?.pixelSize || !pictureId(c)) return false
  const current = capturePreset(c, '')
  return (
    colorKeys.every((k) => current.values[k] === preset.values[k]) &&
    current.lut?.look === preset.lut?.look &&
    current.lut?.amount === preset.lut?.amount &&
    (!!current.lut || hasTone(c) || c.brightness !== 100 || c.saturation !== 100 || c.contrast !== 100)
  )
}
function resetColor(c: Clip): Clip {
  const grade = { ...c.grade }
  delete grade.look
  delete grade.amount
  return {
    ...c,
    ...neutralTone,
    brightness: 100,
    contrast: 100,
    saturation: 100,
    grade: Object.keys(grade).length ? grade : undefined,
  }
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
  const assets = p.assets.map((x) => (x === asset ? { ...asset, sourceColor: preset } : x))
  if (a.moveFrom === undefined) return { assets, clips: p.clips }
  const c = p.clips.find((c) => c.id === a.moveFrom)
  if (!c || pictureId(c) !== asset.id) throw Error('이 원본을 사용하는 현재 시퀀스의 컷을 선택하세요.')
  if (asset.sourceColor) throw Error('이미 원본에 보정이 적용돼 있습니다.')
  if (!preset || !canMoveColor(c, preset))
    throw Error(
      '선택한 컷과 같은 색상과 LUT를 저장한 프리셋이 필요합니다. 크로마 키나 모자이크를 쓴 컷은 옮길 수 없습니다.',
    )
  return { assets, clips: p.clips.map((x) => (x === c ? resetColor(c) : x)) }
}
