import type { Asset, Clip } from './model.ts'
import { isAudio, type Lane } from './tracks.ts'

type ByLane = ReadonlyMap<Lane, readonly Clip[]>
type TimelineIndex = { byLane: ByLane; length: number; count: number }

// Committed clip and asset arrays are immutable. Keep their indexes live
// while the timeline uses them, without retaining every undo-state index.
const timelines = new WeakMap<Clip[], WeakRef<TimelineIndex>>()
const assets = new WeakMap<Asset[], WeakRef<ReadonlyMap<string, Asset>>>()

export function timelineIndex(clips: Clip[]): TimelineIndex {
  const cached = timelines.get(clips)?.deref()
  if (cached?.count === clips.length) return cached
  const byLane = new Map<Lane, Clip[]>()
  let length = 0
  for (const c of clips) {
    const track = byLane.get(c.lane)
    if (track) track.push(c)
    else byLane.set(c.lane, [c])
    length = Math.max(length, c.start + c.len)
  }
  for (const list of byLane.values()) list.sort((a, b) => a.start - b.start)
  const index = { byLane, length, count: clips.length }
  timelines.set(clips, new WeakRef(index))
  return index
}
export function assetIndex(list: Asset[]): ReadonlyMap<string, Asset> {
  const cached = assets.get(list)?.deref()
  if (cached?.size === list.length) return cached
  const index = new Map<string, Asset>()
  for (const a of list) index.set(a.id, a)
  assets.set(list, new WeakRef(index))
  return index
}

export function afterStart(list: readonly Clip[], f: number) {
  let lo = 0,
    hi = list.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (list[mid].start <= f) lo = mid + 1
    else hi = mid
  }
  return lo
}

// A validated track cannot overlap itself. Find the one clip covering f and
// keep its adjacent transition handles, including the far side of a cut.
export function frameCandidates(index: TimelineIndex, f: number) {
  const candidates: Clip[] = []
  for (const [lane, list] of index.byLane) {
    if (isAudio(lane)) continue
    const lo = afterStart(list, f)
    if (!lo) continue
    const active = list[lo - 1]
    if (active.disabled || active.start + active.len <= f) continue
    const prev = list[lo - 2]
    if (prev?.exit?.target === active.id) candidates.push(prev)
    candidates.push(active)
    if (active.exit && lo < list.length) candidates.push(list[lo])
  }
  return candidates
}

export const indexSize = 128
