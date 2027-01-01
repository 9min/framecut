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
    if (c.lane === 'T1' || c.adjustment || !at(c, timelineFrame)) continue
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

export type SourceUse = { clipId: string; lane: Clip['lane']; a: number; b: number; disabled: boolean }

// The clock is monotone within a clip, even during an eased speed change.
// Search both ends of the matching interval so a hold is one result.
export function sourceUses(p: Project, assetId: string, sourceFrame: number): SourceUse[] {
  const asset = p.assets.find((x) => x.id === assetId)
  if (!asset || !Number.isSafeInteger(sourceFrame) || sourceFrame < 0 || sourceFrame >= asset.frames)
    throw Error('원본과 프레임 번호를 확인하세요.')
  const uses: SourceUse[] = []
  for (const c of p.clips) {
    if ((c.visual?.id ?? c.asset) !== assetId) continue
    const reverse = c.clock?.reverse && !c.visual
    const lower = (strict: boolean) => {
      let lo = c.start,
        hi = c.start + c.len
      while (lo < hi) {
        const mid = lo + Math.floor((hi - lo) / 2)
        const distance = (originalFrame(c, mid, asset) - sourceFrame) * (reverse ? -1 : 1)
        if (distance < 0 || (strict && distance === 0)) lo = mid + 1
        else hi = mid
      }
      return lo
    }
    const a = lower(false)
    if (a >= c.start + c.len || originalFrame(c, a, asset) !== sourceFrame) continue
    uses.push({ clipId: c.id, lane: c.lane, a, b: lower(true), disabled: !!c.disabled || !!p.muted[c.lane] })
  }
  const order = new Map<string, number>(layout(p).order.map((lane, i) => [lane, i]))
  return uses.sort((l, r) => l.a - r.a || (order.get(l.lane) ?? 0) - (order.get(r.lane) ?? 0))
}
