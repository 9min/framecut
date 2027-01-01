import { SPF } from './primitives.ts'
import { shapeLevel } from './fades.ts'
import { volumeDb } from './volume.ts'
import type { Clip } from './model.ts'

// Gain in dB is linear between the integer frame keys. In amplitude that
// becomes a geometric series. Re-anchor at every frame, independent of the
// surrounding block, so seeking and splitting produce the same samples.
export function fillLevels(out: Float64Array, c: Clip, start: number, length: number, parent?: Float64Array) {
  const keys = c.volume
  let db = volumeDb(keys, start)
  const incoming = c.fadeIn,
    outgoing = c.fadeOut
  for (let pos = 0; pos < length; pos += SPF) {
    const frame = start + pos / SPF
    const limit = Math.min(length - pos, SPF)
    const next = keys ? volumeDb(keys, frame + 1) : 0
    let gain = db === 0 ? 1 : 10 ** (db / 20)
    const step = db === next ? 1 : 10 ** ((next - db) / (20 * SPF))
    db = next
    const up = incoming && frame < incoming.b ? incoming : undefined
    const down = outgoing && frame + 1 > outgoing.a ? outgoing : undefined
    if (!up && !down) {
      if (step === 1 && !parent) {
        out.fill(gain, pos, pos + limit)
        continue
      }
      for (let j = pos; j < pos + limit; j++) {
        out[j] = parent ? gain * parent[j] : gain
        gain *= step
      }
      continue
    }
    for (let i = 0; i < limit; i++) {
      const f = frame + i / SPF
      let value = gain
      if (up) value *= shapeLevel((f - up.a) / (up.b - up.a), up.curve)
      if (down) value *= shapeLevel((down.b - f) / (down.b - down.a), down.curve)
      out[pos + i] = parent ? value * parent[pos + i] : value
      gain *= step
    }
  }
}
