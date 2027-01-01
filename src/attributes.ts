import { fitGradient } from './gradient-keys.ts'
import { soundSource } from './camera-mic.ts'
import { isAudio as isAudioTrack, isVideo, isText } from './tracks.ts'
import type { Clip, Project } from './model.ts'
import { axes, pose, type Point } from './motion.ts'
import { visibleFade, setFade } from './fades.ts'
import { scaleVolume } from './volume.ts'
import { members } from './selection.ts'

import { toneKeys } from './tone.ts'
export const attributes = [
  'motion',
  'color',
  'grade',
  'blend',
  'audio',
  'eq',
  'volume',
  'fades',
  'title',
] as const
export type Field = (typeof attributes)[number]
export const fieldName: Record<Field, string> = {
  motion: '모션 · 불투명도',
  blend: '혼합 모드',
  color: '밝기 · 대비 · 채도 · 색온도 · 노출',
  grade: 'LUT · 키 · 마스크',
  audio: '게인 · 음소거',
  eq: '이퀄라이저',
  volume: '음량 키프레임',
  fades: '오디오 페이드',
  title: '자막 스타일 · 크기',
}
export type PasteAttributes = {
  type: 'pasteAttributes'
  sourceId: string
  ids: string[]
  fields: Field[]
  snapshot?: Clip
}
export function eligible(p: Project, c: Clip, field: Field) {
  switch (field) {
    case 'motion':
      return !isAudioTrack(c.lane)
    case 'eq':
      return !c.sequence && c.clock?.from !== 0 && !!soundSource(p, c)?.hasSound
    case 'audio':
    case 'volume':
    case 'fades':
      return c.clock?.from !== 0 && (!!c.sequence || !!soundSource(p, c)?.hasSound)
    case 'title':
      return isText(c.lane)
    default:
      return isVideo(c.lane)
  }
}
export function destinations(p: Project, sourceId: string, ids: string[]) {
  const set = new Set(ids)
  if (!set.size || p.clips.filter((c) => set.has(c.id)).length !== set.size)
    throw Error('대상 클립이 변경되었습니다.')
  return members(p, ids).filter((c) => c.id !== sourceId)
}
// Restrict keyframes to the copied, visible span. Preserve the sampled endpoints of trimmed clips.
function fitKeys(source: Clip, target: Clip) {
  if (!source.motion?.length) return
  const points = new Map<number, Point>()
  const last = source.offset + source.len - 1
  const visible = [
    pose(source, source.start),
    ...source.motion.filter((k) => k.frame > source.offset && k.frame < last),
  ]
  if (target.len > 1 && source.len > 1) visible.push(pose(source, source.start + source.len - 1))
  for (const k of visible) {
    const f =
      target.offset + Math.round(((k.frame - source.offset) * (target.len - 1)) / Math.max(1, source.len - 1))
    if (f === target.offset && points.size) continue
    points.set(f, { ...k, frame: f })
  }
  return [...points.values()]
}
export function transfer(p: Project, a: PasteAttributes) {
  const source = a.snapshot ?? p.clips.find((c) => c.id === a.sourceId)
  if (!source || source.id !== a.sourceId) throw Error('복사할 클립을 확인하세요.')
  const targets = destinations(p, source.id, a.ids)
  if (!targets.length || !a.fields.length) throw Error('다른 클립과 옮길 속성을 선택하세요.')
  const updates = new Map<string, Clip>()
  for (const field of new Set(a.fields)) {
    const eligibleTargets = targets.filter((c) => eligible(p, c, field))
    if (!attributes.includes(field) || !eligible(p, source, field) || !eligibleTargets.length)
      throw Error('옮길 수 없는 속성이 있습니다. 영상·음향·자막 대상을 확인하세요.')
    for (const c of eligibleTargets) {
      if (p.locks[c.lane]) throw Error(c.lane + ' 트랙이 잠겨 있어 속성을 붙여넣지 못했습니다.')
      const next = updates.get(c.id) ?? { ...c }
      updates.set(c.id, next)
      switch (field) {
        case 'motion':
          for (const k of axes) next[k] = source[k]
          next.motion = fitKeys(source, c)
          break
        case 'color':
          for (const k of ['brightness', 'contrast', 'saturation'] as const) next[k] = source[k]
          for (const k of toneKeys) next[k] = source[k]
          break
        case 'blend':
          next.blend = source.blend
          break
        case 'grade':
          next.grade = fitGradient(source, c.offset, c.len)
          break
        case 'title':
          next.size = source.size
          next.style = source.style
          break
        case 'volume':
          next.volume = scaleVolume(source, c.offset, c.len)
          break
        case 'eq':
          next.eq = source.eq
          break
        case 'audio':
          next.gain = source.gain
          next.muted = source.muted
          if (!c.sequence) next.audioChannels = source.audioChannels
          break
        case 'fades':
          for (const side of ['in', 'out'] as const) {
            const len = visibleFade(source, side)
            const frames = len ? Math.max(1, Math.round((len * c.len) / source.len)) : 0
            Object.assign(
              next,
              setFade(
                c,
                {
                  type: 'fade',
                  id: c.id,
                  side,
                  frames,
                  curve: (side === 'in' ? source.fadeIn : source.fadeOut)?.curve ?? 'linear',
                },
                true,
              ),
            )
          }
          break
      }
    }
  }
  return p.clips.map((c) => updates.get(c.id) ?? c)
}
