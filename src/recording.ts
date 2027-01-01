import { id, stop, type Clip, type Project } from './model.ts'
import { isAudio, isVideo } from './tracks.ts'
import { activeBus } from './mixer.ts'

export type RecordingEdit = {
  type: 'syncRecording'
  id: string
  audioId: string
  delta: number
  fit?: boolean
  muteCamera?: boolean
  link?: boolean
}
export function recordingPair(p: Project, clips: Clip[]) {
  if (clips.length !== 2) return
  const video = clips.find((c) => isVideo(c.lane)),
    audio = clips.find((c) => isAudio(c.lane))
  if (
    !video ||
    !audio ||
    video.asset === audio.asset ||
    video.clock ||
    audio.clock ||
    !clips.every((c) => p.assets.some((a) => a.id === c.asset && a.hasSound))
  )
    return
  const guess = video.start - video.offset - audio.start + audio.offset
  return { video, audio, guess }
}
export function recordingPlacement(p: Project, a: RecordingEdit) {
  const pair = recordingPair(
    p,
    p.clips.filter((c) => c.id === a.id || c.id === a.audioId),
  )
  if (!pair || pair.video.id !== a.id || !Number.isSafeInteger(a.delta))
    throw Error('배속을 바꾸지 않은 영상과 다른 원본의 녹음 한 개를 선택하세요.')
  const { video, audio } = pair
  if (p.locks[video.lane] || p.locks[audio.lane]) throw Error('두 트랙의 잠금을 먼저 해제하세요.')
  if (audio.disabled || video.disabled) throw Error('비활성 클립을 먼저 켜세요.')
  const linked =
    video.group && audio.group === video.group && p.clips.filter((c) => c.group === video.group).length === 2
  if ((audio.group || video.group) && !linked) throw Error('다른 클립과 묶인 그룹을 먼저 해제하세요.')
  const raw = video.start - video.offset + audio.offset - a.delta
  const start = Math.max(a.fit ? video.start : 0, raw)
  const end = Math.min(a.fit ? stop(video) : Infinity, raw + audio.len)
  if (start >= stop(video) || end <= video.start)
    throw Error('정렬 후 겹치는 구간이 없습니다. 음원 길이와 싱크를 확인하세요.')
  if (p.clips.some((c) => c.id !== audio.id && c.lane === audio.lane && c.start < end && stop(c) > start))
    throw Error('정렬 위치에 다른 음원이 있습니다. 겹치는 곳을 비우거나 영상 길이에 맞추세요.')
  const canMute =
    start <= video.start && end >= stop(video) && !audio.muted && !p.muted[audio.lane] && activeBus(p, audio)
  if (a.muteCamera && !canMute) throw Error('영상 전체를 덮는 소리가 켜진 녹음이 필요합니다.')
  return {
    video,
    audio,
    raw,
    canMute,
    start,
    offset: audio.offset + start - raw,
    len: end - start,
    skip: start - raw,
    tail: raw + audio.len - end,
  }
}
export function alignRecording(p: Project, a: RecordingEdit) {
  const { video, audio, start, len, offset } = recordingPlacement(p, a)
  const group = video.group ?? (a.link ? id() : undefined)
  return p.clips.map((c) =>
    c === video
      ? { ...video, group, muted: a.muteCamera || video.muted }
      : c === audio
        ? { ...audio, group, start, len, offset }
        : c,
  )
}
