import type { Clip, Project } from './model.ts'
import { flat } from './mixer.ts'
import { changeTracks, isAudio, isVideo, layout, nextLane, type audios } from './tracks.ts'

export type AudioLane = (typeof audios)[number]
export type DetachEdit = { type: 'detachAudio'; id: string; lane?: AudioLane }

// Keep the clip mix unchanged on auto placement. Explicit destinations opt into
// an existing channel's mix so dialogue can be routed through a chosen bus.
export function audioTarget(p: Project, c: Clip, requested?: AudioLane) {
  if (
    !isVideo(c.lane) ||
    c.clock?.from === 0 ||
    !p.assets.some((a) => a.id === c.asset && a.kind === 'video' && a.hasSound)
  )
    throw Error('소리가 있는 영상 클립을 선택하세요.')
  if (p.locks[c.lane]) throw Error(c.lane + ' 트랙이 잠겨 있습니다.')
  if (c.muted) throw Error('이미 음소거된 영상입니다. 내장 소리를 먼저 확인하세요.')
  const source = p.mixer?.[c.lane] ?? flat
  const muted = !!p.muted[c.lane]
  const usable = (l: AudioLane) =>
    !p.locks[l] &&
    !p.clips.some((x) => x.lane === l && x.start < c.start + c.len && x.start + x.len > c.start)
  const available = layout(p).order.filter(isAudio)
  if (requested) {
    if (!available.includes(requested) || !usable(requested))
      throw Error('분리할 오디오 트랙의 잠금과 빈 구간을 확인하세요.')
    return { project: p, lane: requested }
  }
  for (const lane of available) {
    const dest = p.mixer?.[lane] ?? flat
    if (
      usable(lane) &&
      !!p.muted[lane] === muted &&
      source.mute === dest.mute &&
      source.solo === dest.solo &&
      source.balance === dest.balance &&
      source.gain === dest.gain
    )
      return { project: p, lane }
  }
  const next = nextLane(p, 'audio')
  if (!next || !isAudio(next)) throw Error('같은 믹서 설정으로 분리할 빈 오디오 트랙이 없습니다.')
  const project = changeTracks(p, { type: 'track', action: 'add', lane: next })
  if (source !== flat) project.mixer = { ...p.mixer, [next]: { ...source } }
  if (muted) project.muted = { ...p.muted, [next]: true }
  return { project, lane: next }
}
