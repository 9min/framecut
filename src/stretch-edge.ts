import { speedPartner } from './audio-edits.ts'
import { speedForFrames, retimed, sourceTime, type DurationEdit } from './retime.ts'
import type { Clip, Project } from './model.ts'
import { isAudio, isVideo } from './tracks.ts'
export type Edge = 'left' | 'right'
export function durationBounds(c: Clip) {
  const width = Math.abs(sourceTime(c, c.offset + c.len) - sourceTime(c, c.offset))
  return {
    width,
    minLength: Math.max(1, Math.ceil(width / 4 - 1e-8)),
    maxLength: Math.min(2592000, Math.floor(width * 4 + 1e-8)),
  }
}
// Read adjacent boundaries only once per drag. A separated soundtrack can have less room than its picture.
export function stretchBounds(p: Project, c: Clip, edge: Edge) {
  const media = p.assets.find((a) => a.id === c.asset)
  if (!media || media.kind === 'image' || (!isAudio(c.lane) && !isVideo(c.lane)) || c.clock?.from === 0)
    throw Error('재생 가능한 영상이나 오디오의 끝을 끌어 주세요.')
  if (c.rig || c.visual) throw Error('멀티캠이나 테이크 교체 전 원본에서 속도를 설정하세요.')
  const partner = speedPartner(p, c)
  if (c.group && !partner) throw Error('개별 속도를 바꾸려면 그룹을 해제하세요.')
  if (p.locks[c.lane] || (partner && p.locks[partner.lane]))
    throw Error('연결된 트랙의 잠금을 먼저 해제하세요.')
  const { minLength, maxLength } = durationBounds(c)
  const end = c.start + c.len
  let room = edge === 'left' ? end : 2592000
  for (const x of p.clips) {
    if (x.lane !== c.lane && x.lane !== partner?.lane) continue
    if (edge === 'left' && x.start + x.len <= c.start) room = Math.min(room, end - x.start - x.len)
    if (edge === 'right' && x.start >= end) room = Math.min(room, x.start - c.start)
  }
  const max = Math.min(room, maxLength)
  if (max < minLength) throw Error('이 구간은 25~400% 범위에 맞출 수 없습니다.')
  return { edge, min: minLength, max, partner, room }
}
export type Stretch = ReturnType<typeof stretchBounds>
export function stretchAction(c: Clip, s: Stretch, frames: number): DurationEdit {
  return {
    type: 'fitDuration',
    id: c.id,
    frames,
    linked: !!s.partner,
    ripple: false,
    anchor: s.edge === 'left' ? 'end' : 'start',
  }
}
export function stretchGhost(c: Clip, s: Stretch, frames: number): Clip {
  if (frames === c.len) return c
  // Skip envelope and keyframe resampling during the drag. Restore them when committing once on pointer-up.
  const sample = retimed(
    { ...c, motion: undefined, volume: undefined, fadeIn: undefined, fadeOut: undefined },
    { type: 'speed', id: c.id, from: speedForFrames(c, frames), reverse: c.clock?.reverse },
  )
  return { ...sample, start: s.edge === 'left' ? c.start + c.len - frames : c.start }
}
