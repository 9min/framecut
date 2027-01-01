import { stop, type Asset, type Clip, type Lane, type Project } from './model.ts'
import { activeBus, channelGains } from './mixer.ts'

type Entry = { clip: Clip; asset: Asset; rank: number }

// One forward pass per playback, export or analysis job. Sorting start events
// only changes lookup order, never the order of floating-point additions.
export function audioPlan(p: Project, first: number, last: number) {
  const assets = new Map<string, Asset>()
  for (const a of p.assets) if (a.hasSound) assets.set(a.id, a)
  const buses = new Map<Lane, boolean>()
  const starts: Entry[] = []
  if (assets.size)
    p.clips.forEach((clip, rank) => {
      if (
        clip.start >= last ||
        stop(clip) <= first ||
        clip.disabled ||
        clip.muted ||
        clip.clock?.from === 0 ||
        p.muted[clip.lane]
      )
        return
      const asset = assets.get(clip.asset)
      if (!asset) return
      let active = buses.get(clip.lane)
      if (active === undefined) {
        active = activeBus(p, clip)
        buses.set(clip.lane, active)
      }
      if (active) starts.push({ clip, asset, rank })
    })
  starts.sort((a, b) => a.clip.start - b.clip.start)
  let cursor = 0
  const playing: (Entry & { gain: [number, number] })[] = []
  return {
    count: starts.length,
    // Internal scratch array, valid until the next non-overlapping block.
    block(from: number, end: number) {
      let keep = 0
      for (const entry of playing) if (stop(entry.clip) > from) playing[keep++] = entry
      playing.length = keep
      while (cursor < starts.length && starts[cursor].clip.start < end) {
        const entry = starts[cursor++]
        if (stop(entry.clip) <= from) continue
        const gain = channelGains(p, entry.clip)
        let i = playing.length
        while (i && playing[i - 1].rank > entry.rank) i--
        playing.splice(i, 0, { ...entry, gain })
      }
      return playing
    },
  }
}
