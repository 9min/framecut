import { FPS, at, clamp, duration, type Asset, type Clip, type Project } from './model.ts'
import { pictureTime } from './retime.ts'
import { childProject } from './sequences.ts'
import { layout, isText } from './tracks.ts'

export type Match = {
  clipId: string
  lane: Clip['lane']
  asset: string
  sourceFrame: number
  timelineFrame: number
  path?: string[]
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
  const result = lookup(p, timelineFrame, selected, clipId)
  if (!result) throw Error('이 위치에서 원본을 찾을 영상이나 오디오가 없습니다.')
  return result
}

function lookup(
  p: Project,
  timelineFrame: number,
  selected?: string,
  clipId?: string,
): { asset: Asset; match: Match } | undefined {
  if (!Number.isSafeInteger(timelineFrame) || timelineFrame < 0)
    throw Error('원본을 찾을 위치에 재생 헤드를 놓으세요.')
  // A read-only match is valid even on locked tracks. Prefer the current
  // selection, then the frontmost visible picture, then available audio.
  const visible = new Map<string, Clip>()
  let preferred: Clip | undefined
  for (const c of p.clips) {
    if (isText(c.lane) || c.adjustment || !at(c, timelineFrame)) continue
    if (clipId) {
      if (c.id === clipId) {
        preferred = c
        break
      }
      continue
    }
    if (c.disabled || p.muted[c.lane]) continue
    if (c.id === selected) {
      preferred = c
      continue
    }
    visible.set(c.lane, c)
  }
  const candidates = preferred ? [preferred] : []
  if (!clipId)
    for (const lane of layout(p).order) {
      const c = visible.get(lane)
      if (c) candidates.push(c)
    }
  for (const choice of candidates) {
    if (choice.sequence) {
      const seq = p.sequences?.find((s) => s.id === choice.sequence)
      if (!seq) continue
      const nested = lookup(childProject(p, seq), choice.offset + timelineFrame - choice.start)
      if (!nested) continue
      return {
        asset: nested.asset,
        match: {
          ...nested.match,
          clipId: choice.id,
          lane: choice.lane,
          timelineFrame,
          path: [seq.name, ...(nested.match.path ?? [])],
        },
      }
    }
    const asset = p.assets.find((a) => a.id === (choice.visual?.id ?? choice.asset))
    if (!asset) throw Error('원본 파일을 찾지 못했습니다.')
    return {
      asset,
      match: {
        clipId: choice.id,
        lane: choice.lane,
        asset: asset.id,
        sourceFrame: originalFrame(choice, timelineFrame, asset),
        timelineFrame,
      },
    }
  }
}
export type SourceUse = {
  clipId: string
  lane: Clip['lane']
  a: number
  b: number
  disabled: boolean
  path?: string[]
}

// The clock is monotone within a clip, even during an eased speed change.
// Search both ends of the matching interval so a hold is one result.
export function sourceUses(p: Project, assetId: string, sourceFrame: number): SourceUse[] {
  const asset = p.assets.find((x) => x.id === assetId)
  if (!asset || !Number.isSafeInteger(sourceFrame) || sourceFrame < 0 || sourceFrame >= asset.frames)
    throw Error('원본과 프레임 번호를 확인하세요.')
  return projectUses(p, asset, sourceFrame, new Map())
}

function projectUses(p: Project, asset: Asset, sourceFrame: number, cache: Map<string, SourceUse[]>) {
  const assetId = asset.id
  const uses: SourceUse[] = []
  for (const c of p.clips) {
    if (c.sequence) {
      const seq = p.sequences?.find((s) => s.id === c.sequence)
      if (!seq) continue
      let local = cache.get(seq.id)
      if (!local) {
        local = projectUses(childProject(p, seq), asset, sourceFrame, cache)
        cache.set(seq.id, local)
      }
      for (const use of local) {
        const begin = Math.max(c.offset, use.a),
          end = Math.min(c.offset + c.len, use.b)
        if (begin >= end) continue
        uses.push({
          clipId: c.id,
          lane: c.lane,
          a: c.start + begin - c.offset,
          b: c.start + end - c.offset,
          disabled: use.disabled || !!c.disabled || !!p.muted[c.lane],
          path: [seq.name, ...(use.path ?? [])],
        })
      }
      continue
    }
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
