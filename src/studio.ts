import { demo, edit, stop } from './model.ts'

// These four silent views are practice material. The soundtrack stays on A1.
// Build the example through the same editing operations that creators use.
export function studio(peaks: number[]) {
  let p = demo(peaks)
  p.title = '알프스 · 멀티캠 실습'
  const first = p.clips[0]
  const end = stop(first)
  p = edit(p, {
    type: 'multicam',
    id: first.id,
    angles: p.assets.slice(0, 4).map((a) => ({ id: a.id, delta: 0 })),
    cuts: [0, 45, 90, 135].map((frame, i) => ({ frame, camera: i + 1 })),
  })
  const ids = p.clips.filter((c) => c.lane === 'V1' && c.start < end).map((c) => c.id)
  p = edit(p, { type: 'nest', ids, name: '네 시점의 오프닝' })
  p = edit(p, { type: 'adjustment', a: 0, b: end, preset: 'vivid', opacity: 75 })
  p = edit(p, { type: 'track', lane: 'T1', action: 'rename', name: '한국어' })
  p = edit(p, { type: 'captionTrack', lane: 'T1', action: 'duplicate', name: 'English' })
  const english = ['Dolomites at dawn', 'Above the clouds']
  for (const [i, c] of p.clips.filter((c) => c.lane === 'T2').entries()) {
    p = edit(p, { type: 'change', id: c.id, patch: { text: english[i] } })
  }
  p = edit(p, { type: 'captionTrack', lane: 'T1', action: 'solo' })
  const entry = p.clips.find((c) => c.sequence)!
  return { project: p, selection: entry.id, head: 54 }
}
