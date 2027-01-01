import type { Project } from './model.ts'
import type { Sources } from './media.ts'
import { mediaIds } from './sequences.ts'
export function renderSources(project: Project, sources: Sources) {
  const registry = { sequences: new Set<string>(), cameras: new Set<string>() }
  const ids = mediaIds(project, project.clips, registry)
  // The timeline and its nested sequences are immutable. Keep references to used originals
  // while leaving the media bin's thumbnail strips, waveforms and notes out of each worker.
  const assets = project.assets
    .filter((asset) => ids.has(asset.id) || registry.cameras.has(asset.id))
    .map((asset) => ({ ...asset, poster: '', strip: '', peaks: undefined }))
  const files = Object.fromEntries(Object.entries(sources).filter(([key]) => ids.has(key)))
  const sequences = project.sequences
    ?.filter((s) => registry.sequences.has(s.id))
    .map((s) => ({ ...s, notes: undefined }))
  const p = { ...project, sequences, assets, focus: undefined, notes: undefined }

  return { p, files }
}
