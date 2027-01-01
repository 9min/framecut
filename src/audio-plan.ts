import { micAngle, projectMic } from './camera-mic.ts'
import { stop, type Asset, type Clip, type Lane, type Project } from './model.ts'
import type { SequenceLevel } from './sequence-levels.ts'
import { childProject } from './sequences.ts'
import { activeBus, channelGains } from './mixer.ts'

type Entry = { clip: Clip; asset: Asset; rank: number; level?: SequenceLevel; nestedGain?: [number, number] }

// One forward pass per playback, export or analysis job. Sorting start events
// only changes lookup order, never the order of floating-point additions.
export function audioPlan(p: Project, first: number, last: number) {
  const assets = new Map<string, Asset>()
  for (const a of p.assets) if (a.hasSound) assets.set(a.id, a)
  const buses = new Map<Lane, boolean>()
  const starts: Entry[] = []
  // Project only the audible source intervals of each nested instance.
  // Keep the leaf's original keyframe clock and batch size at every depth.
  const addChild = (
    parent: Project,
    c: Clip,
    shift: number,
    left: number,
    right: number,
    l = 1,
    r = 1,
    parentLevel?: SequenceLevel,
  ) => {
    const seq = parent.sequences?.find((s) => s.id === c.sequence)
    if (!seq) return
    const [gl, gr] = channelGains(parent, c)
    const child = childProject(parent, seq)
    const base = shift + c.start - c.offset
    const level = c.fadeIn || c.fadeOut || c.volume ? { clip: c, base, parent: parentLevel } : parentLevel
    for (let x of child.clips) {
      const start = Math.max(left, x.start + base),
        end = Math.min(right, stop(x) + base)
      if (
        start >= end ||
        start >= last ||
        end <= first ||
        x.disabled ||
        x.muted ||
        x.clock?.from === 0 ||
        child.muted[x.lane] ||
        !activeBus(child, x)
      )
        continue
      if (x.sequence) {
        addChild(child, x, base, start, end, l * gl, r * gr, level)
        continue
      }
      const angle = micAngle(x)
      if (angle) x = projectMic(x, assets.get(angle.id))
      const asset = assets.get(x.asset)
      if (!asset) continue
      const [ll, rr] = channelGains(child, x)
      const rank = starts.length
      const clip = {
        ...x,
        id: 'seq:' + rank + ':' + x.id,
        start,
        offset: x.offset + start - base - x.start,
        len: end - start,
      }
      starts.push({ clip, asset, rank, level, nestedGain: [l * gl * ll, r * gr * rr] })
    }
  }
  if (assets.size)
    p.clips.forEach((clip) => {
      if (
        clip.start >= last ||
        stop(clip) <= first ||
        clip.disabled ||
        clip.muted ||
        clip.clock?.from === 0 ||
        p.muted[clip.lane]
      )
        return
      if (clip.sequence) {
        if (activeBus(p, clip)) addChild(p, clip, 0, clip.start, stop(clip))
        return
      }
      const angle = micAngle(clip)
      if (angle) clip = projectMic(clip, assets.get(angle.id))
      const asset = assets.get(clip.asset)
      if (!asset) return
      let active = buses.get(clip.lane)
      if (active === undefined) {
        active = activeBus(p, clip)
        buses.set(clip.lane, active)
      }
      if (active) starts.push({ clip, asset, rank: starts.length })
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
        const gain = entry.nestedGain ?? channelGains(p, entry.clip)
        let i = playing.length
        while (i && playing[i - 1].rank > entry.rank) i--
        playing.splice(i, 0, { ...entry, gain })
      }
      return playing
    },
  }
}
