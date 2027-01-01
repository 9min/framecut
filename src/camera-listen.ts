import { clip, reusePictures, type Clip, type Project } from './model.ts'
import { projectMic, micSpan } from './camera-mic.ts'
import type { Angle, Switch } from './multicam.ts'
import { assetIndex } from './frame-index.ts'

export function listenOptions(p: Project, first: Clip, end: number, angles: Angle[]) {
  const assets = assetIndex(p.assets)
  return angles.map((a, i) => {
    const asset = assets.get(a.id)!
    const span = asset.hasSound ? micSpan(a, first, end, asset.frames) : undefined
    return { asset, number: i + 1, span }
  })
}

// Audition the raw recordings at unity. These ephemeral clips do not modify
// the edit, its saved microphone mode, its mix or the video grid.
export function listenGrid(
  grid: Project,
  first: Clip,
  end: number,
  angles: Angle[],
  solo: number,
  cuts?: Switch[],
) {
  if (solo === 1) return grid
  const sources = listenOptions(grid, first, end, angles)
  const clips = grid.clips.map((c) => (c.muted ? c : { ...c, muted: true }))
  if (cuts && solo === -1) {
    const base = clip(sources[0].asset, first.start, 'A1')
    for (const [i, cut] of cuts.entries()) {
      const visual = cut.camera > 1 ? angles[cut.camera - 1] : undefined
      const len = (cuts[i + 1]?.frame ?? end) - cut.frame
      const speaker = projectMic(
        {
          ...base,
          id: 'listen:' + i,
          start: cut.frame,
          len,
          offset: first.offset + cut.frame - first.start,
          visual,
          followAudio: true,
        },
        sources[cut.camera - 1]?.asset,
      )
      clips.push({ ...speaker, visual: undefined, followAudio: undefined })
    }
  } else {
    const source = sources[solo - 1]
    if (source?.span) clips.push({ ...clip(source.asset, source.span.start, 'A1'), ...source.span })
  }
  return reusePictures(grid, { ...grid, clips })
}
