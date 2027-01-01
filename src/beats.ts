import { FPS, SR } from './primitives.ts'

export type BeatOptions = { sensitivity?: number; minimumFrames?: number; every?: number }
const rate = 100,
  hop = SR / rate

// One energy estimate per 10 ms, independent of decoder packet boundaries.
// Measure both channels separately so opposite polarity hits aren't lost.
// First differences help short transients stand out over a sustained bass.
export class BeatFinder {
  private left = 0
  private right = 0
  private energy = 0
  private high = 0
  private count = 0
  private levels: number[] = []
  push(samples: Float32Array) {
    if (samples.length % 2) throw Error('스테레오 오디오 데이터를 확인하세요.')
    for (let i = 0; i < samples.length; i += 2) {
      const l = samples[i],
        r = samples[i + 1]
      this.energy += l * l + r * r
      this.high += (l - this.left) ** 2 + (r - this.right) ** 2
      this.left = l
      this.right = r
      if (++this.count === hop) this.flush()
    }
  }
  private flush() {
    const level = (Math.sqrt(this.energy) + Math.sqrt(this.high) * 1.5) / Math.sqrt(this.count * 2)
    if (!Number.isFinite(level)) throw Error('오디오 샘플을 읽을 수 없습니다.')
    this.levels.push(level)
    this.energy = this.high = this.count = 0
  }
  positions(start: number, length: number, options: BeatOptions = {}) {
    const { sensitivity = 50, minimumFrames = 6, every = 1 } = options
    if (
      !Number.isFinite(sensitivity) ||
      sensitivity < 0 ||
      sensitivity > 100 ||
      !Number.isInteger(minimumFrames) ||
      minimumFrames < 3 ||
      minimumFrames > 300 ||
      ![1, 2, 4, 8].includes(every)
    )
      throw Error('강세 감지 설정을 확인하세요.')
    if (this.count) this.flush()
    const levels = this.levels
    const rises = new Float32Array(levels.length)
    let peak = 0
    for (let k = 0; k < levels.length; k++) {
      // A clip can start part way through an already steady note.
      if (!k && levels.length > 6 && levels[6] > levels[0] * 0.6) continue
      let bed = 0
      for (let j = Math.max(0, k - 5); j < k; j++) bed += levels[j]
      bed /= Math.min(5, k) || 1
      const rise = Math.max(0, levels[k] - Math.max(bed * 1.12, (levels[k - 1] ?? 0) * 0.85))
      rises[k] = rise
      peak = Math.max(peak, rise)
    }
    const bias = 1 - sensitivity / 100
    const gate = Math.max(0.0015, peak * (0.03 + 0.7 * bias * bias))
    const hits: { frame: number; strength: number }[] = []
    let nearby = 0
    // Compare to the local attack density as well as to the loudest attack.
    for (let k = -30; k < rises.length; k++) {
      nearby += (rises[k + 30] ?? 0) - (rises[k - 31] ?? 0)
      const v = rises[k]
      if (
        k < 0 ||
        v < gate ||
        v < (nearby / 61) * (1.4 + 3 * bias) ||
        v <= (rises[k - 1] ?? 0) ||
        v < (rises[k + 1] ?? 0)
      )
        continue
      const frame = start + Math.round((k * FPS) / rate)
      if (frame >= start + length) continue
      const prior = hits.at(-1)
      if (prior && frame - prior.frame < minimumFrames) {
        if (prior.strength < v) hits[hits.length - 1] = { frame, strength: v }
      } else hits.push({ frame, strength: v })
    }
    return hits.filter((_, i) => i % every === 0).map((h) => h.frame)
  }
}

// Preserve existing markers without moving the phase of the every-N selection.
export function beatMarkers(frames: number[], existing: number[]) {
  if (!frames.length) throw Error('뚜렷한 강세가 없습니다. 다른 구간을 선택하거나 민감도를 올리세요.')
  const keep = new Set(existing)
  const fresh = frames.filter((f) => !keep.has(f))
  if (!fresh.length) throw Error('찾은 위치에 이미 마커가 있습니다.')
  if (fresh.length > 200) throw Error('마커가 200개를 넘습니다. 간격을 늘리거나 클립을 나눠 주세요.')
  return fresh.map((frame) => ({ type: 'marker' as const, frame }))
}
