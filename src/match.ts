import { FPS, at, clamp, duration, type Asset, type Clip, type Project } from './model.ts'
import { pictureTime } from './retime.ts'
import { layout } from './tracks.ts'

export type Match = {
  clipId: string
  lane: Clip['lane']
  asset: string
  sourceFrame: number
  timelineFrame: number
}

// Use the same virtual clip clock as the compositor. On reverse playback
// pictureTime handles the exclusive end of the source interval.
export function originalFrame(c: Clip, frame: number, asset: Asset) {
  if (asset.kind === 'image') return 0
  const pos = c.offset + frame - c.start
  return clamp(Math.floor(pictureTime(c, pos) + 0.00001 * FPS), 0, asset.frames - 1)
}
export function matchSource(p: Project, position: number, selected?: string, clipId?: string) {
  const timelineFrame = position === duration(p) ? position - 1 : position
  if (!Number.isSafeInteger(timelineFrame) || timelineFrame < 0)
    throw Error('원본을 찾을 위치에 재생 헤드를 놓으세요.')
  // A read-only match is valid even on locked tracks. Prefer the current
  // selection, then the frontmost visible picture, then available audio.
  const visible = new Map<string, Clip>()
  let choice: Clip | undefined
  for (const c of p.clips) {
    if (c.lane === 'T1' || !at(c, timelineFrame)) continue
    if (clipId) {
      if (c.id === clipId) {
        choice = c
        break
      }
      continue
    }
    if (c.disabled || p.muted[c.lane]) continue
    if (c.id === selected) {
      choice = c
      break
    }
    visible.set(c.lane, c)
  }
  if (!choice && !clipId)
    for (const lane of layout(p).order) {
      choice = visible.get(lane)
      if (choice) break
    }
  if (!choice) throw Error('이 위치에서 원본을 찾을 영상이나 오디오가 없습니다.')
  const asset = p.assets.find((a) => a.id === (choice.visual?.id ?? choice.asset))
  if (!asset) throw Error('원본 파일을 찾지 못했습니다.')
  const match: Match = {
    clipId: choice.id,
    lane: choice.lane,
    asset: asset.id,
    sourceFrame: originalFrame(choice, timelineFrame, asset),
    timelineFrame,
  }
  return { asset, match }
}
