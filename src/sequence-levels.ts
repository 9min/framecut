import { fadeLevel } from './fades.ts'
import { SPF, type Clip } from './model.ts'

// A sequence clip's envelopes run on its source clock. base is the root timeline
// frame at which frame zero of that source would play, even when it was trimmed.
export type SequenceLevel = { clip: Clip; base: number; parent?: SequenceLevel }

export class SequenceLevels {
  private cache = new Map<SequenceLevel, Float64Array>()
  private pool: Float64Array[] = []
  private frame = -1
  private length = 0

  // Shared by all audible leaves of the same instance during this mix block.
  // Reuse only the maximum concurrently active buffers, never one per clip in the project.
  block(node: SequenceLevel, frame: number, length: number): Float64Array {
    if (this.frame !== frame || this.length !== length) {
      this.frame = frame
      this.length = length
      this.cache.clear()
    }
    const cached = this.cache.get(node)
    if (cached) return cached
    const outer = node.parent && this.block(node.parent, frame, length)
    const index = this.cache.size
    let samples = this.pool[index]
    if (!samples || samples.length < length) samples = this.pool[index] = new Float64Array(length)
    const start = frame - node.base
    for (let i = 0; i < length; i++)
      samples[i] = fadeLevel(node.clip, start + i / SPF) * (outer ? outer[i] : 1)
    this.cache.set(node, samples)
    return samples
  }
}
