import { soundSource } from './camera-mic.ts'
import type { Clip, Project } from './model.ts'
import { setFade, type Fade, type FadeShape } from './fades.ts'
import { activeBus } from './mixer.ts'

export const crossfadeCurves = ['power', 'linear', 'smooth'] as const
export type CrossfadeCurve = (typeof crossfadeCurves)[number]
export type CrossfadeEdit = {
  type: 'audioCrossfade'
  ids: string[]
  curve?: CrossfadeCurve | 'none'
  replace?: boolean
}

function same(fade: Fade | undefined, from: number, frames: number) {
  return fade && fade.a === from && fade.b === from + frames ? (fade.curve ?? 'linear') : undefined
}

// Link the two ramp lengths to the overlap at edit time. The clips remain
// independently trimmable and use the standard source-relative audio envelope.
export function crossfadeInfo(p: Project, clips: Clip[]) {
  if (
    clips.length !== 2 ||
    clips.some((c) => c.clock?.from === 0 || !(c.sequence || soundSource(p, c)?.hasSound))
  )
    return
  const [left, right] = clips[0].start < clips[1].start ? clips : [clips[1], clips[0]]
  const start = right.start,
    end = left.start + left.len
  if (left.lane === right.lane || left.start >= start || end <= start || end >= start + right.len) return
  const frames = end - start
  const out = same(left.fadeOut, left.offset + left.len - frames, frames)
  const incoming = same(right.fadeIn, right.offset, frames)
  const current: FadeShape | undefined =
    out && out === incoming && crossfadeCurves.some((c) => c === out) ? out : undefined
  const conflict = !current && !!(left.fadeOut || right.fadeIn)
  const silent = clips.some((c) => c.muted || c.disabled || p.muted[c.lane] || !activeBus(p, c))
  return { left, right, start, end, frames, current, conflict, silent }
}
export function crossfade(p: Project, op: CrossfadeEdit) {
  const clips = op.ids.map((id) => p.clips.find((c) => c.id === id)).filter((c): c is Clip => !!c)
  const pair = op.ids.length === 2 && crossfadeInfo(p, clips)
  if (!pair) throw Error('다른 트랙에서 끝과 시작이 일부 겹치는 소리 클립 두 개를 선택하세요.')
  const { left, right, frames, conflict, current } = pair
  if (p.locks[left.lane] || p.locks[right.lane]) throw Error('선택한 오디오 전환의 트랙이 잠겨 있습니다.')
  const curve = op.curve ?? 'power'
  if (curve === 'none') {
    if (!current) throw Error('겹친 길이와 일치하는 교차 페이드가 없습니다.')
    return { ...pair, curve, fadeOut: undefined, fadeIn: undefined }
  }
  if (!crossfadeCurves.includes(curve)) throw Error('교차 페이드 곡선을 확인하세요.')
  if (conflict && !op.replace)
    throw Error('앞 클립의 페이드 아웃과 뒤 클립의 페이드 인을 덮어쓸지 확인하세요.')
  const { fadeOut } = setFade(left, { type: 'fade', id: left.id, side: 'out', frames, curve }, true)
  const { fadeIn } = setFade(right, { type: 'fade', id: right.id, side: 'in', frames, curve }, true)
  return { ...pair, curve, fadeOut, fadeIn }
}
