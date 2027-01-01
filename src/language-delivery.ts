import { stop, type Project, type Range } from './model.ts'
import { layout, textRows } from './tracks.ts'
import { serializeCaptions } from './captions.ts'
import type { Edition } from './delivery-settings.ts'
export * from './delivery-settings.ts'

// The active timeline owns its languages. A nested title remains part of the shot.
export function edition(p: Project, span: Range, lane: Edition) {
  const tracks = layout(p)
  const muted = { ...p.muted }
  for (const row of textRows(tracks)) muted[row] = row !== lane
  const project = { ...p, muted }
  if (lane === 'clean') return { project, name: 'Clean', subtitles: [] }
  const label = (tracks.names[lane] ?? '')
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}\p{N}_ -]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ')
  const name = lane + (label ? '_' + Array.from(label).slice(0, 40).join('').trim() : '')
  const cues = p.clips
    .filter((c) => c.lane === lane && !c.disabled && c.start < span.b && stop(c) > span.a)
    .map((c) => {
      const start = Math.max(c.start, span.a)
      return { ...c, start: start - span.a, len: Math.min(stop(c), span.b) - start }
    })
  const subtitles = (['srt', 'vtt'] as const).map((ext) => ({
    name: name + '.' + ext,
    text: serializeCaptions(cues, ext, lane),
  }))
  return { project, name, subtitles }
}
