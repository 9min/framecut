import { SR, SPF, type Range, type Project } from './model.ts'

// ITU-R BS.1770-5, Annex 1 tables 1–2 and Annex 2. Stereo / 48 kHz only.
const phase0 = [
  0.001708984375, 0.010986328125, -0.0196533203125, 0.033203125, -0.0594482421875, 0.1373291015625,
  0.97216796875, -0.102294921875, 0.047607421875, -0.026611328125, 0.014892578125, -0.00830078125,
]
const phase1 = [
  -0.0291748046875, 0.029296875, -0.0517578125, 0.089111328125, -0.16650390625, 0.465087890625, 0.77978515625,
  -0.2003173828125, 0.1015625, -0.0582275390625, 0.0330810546875, -0.0189208984375,
]
const phases = [phase0, phase1, phase1.slice().reverse(), phase0.slice().reverse()]
const step = SR / 10
const db = (amplitude: number) => (amplitude > 0 ? 20 * Math.log10(amplitude) : null)
const lufs = (energy: number) => -0.691 + 10 * Math.log10(energy)
const floor = 10 ** ((-70 + 0.691) / 10)

class Channel {
  private delay = new Float64Array(24)
  private pos = 0
  private s1 = 0
  private s2 = 0
  private t1 = 0
  private t2 = 0
  weighted(x: number) {
    const y = 1.53512485958697 * x + this.s1
    this.s1 = -2.69169618940638 * x + 1.69065929318241 * y + this.s2
    this.s2 = 1.19839281085285 * x - 0.73248077421585 * y
    const z = y + this.t1
    this.t1 = -2 * y + 1.99004745483398 * z + this.t2
    this.t2 = y - 0.99007225036621 * z
    return z * z
  }
  peak(x: number) {
    const line = this.delay
    const i = (this.pos = this.pos === 0 ? 11 : this.pos - 1)
    line[i] = line[i + 12] = x
    let peak = 0
    for (let k = 0; k < 4; k++) {
      let value = 0
      const taps = phases[k]
      for (let j = 0; j < 12; j++) value += line[i + j] * taps[j]
      peak = Math.max(peak, Math.abs(value))
    }
    return peak
  }
}

export type Reading = {
  range: Range
  integrated: number | null
  momentary: number | null
  samplePeak: number | null
  truePeak: number | null
  peakFrame: number | null
  blocks: number
  gated: number
  history: (number | null)[]
  frames: number[]
}

export class LoudnessMeter {
  private left = new Channel()
  private right = new Channel()
  private total = 0
  private energy = 0
  private windows = new Float64Array(4)
  private blocks: number[] = []
  private max = 0
  private sample = 0
  private peakAt = 0

  private record(x: number, y: number) {
    const peak = Math.max(this.left.peak(x), this.right.peak(y))
    if (peak > this.max) {
      this.max = peak
      this.peakAt = this.total - 6
    }
    const sample = Math.max(Math.abs(x), Math.abs(y))
    this.sample = Math.max(this.sample, sample)
    if (sample > this.max) {
      this.max = sample
      this.peakAt = this.total
    }
  }
  push(samples: Float32Array) {
    if (samples.length % 2) throw Error('스테레오 신호를 확인하세요.')
    for (let i = 0; i < samples.length; i += 2) {
      const x = samples[i],
        y = samples[i + 1]
      this.record(x, y)
      this.energy += this.left.weighted(x) + this.right.weighted(y)
      if (++this.total % step) continue
      const group = this.total / step
      const w = this.windows
      w[(group - 1) % 4] = this.energy
      this.energy = 0
      if (group >= 4) this.blocks.push((w[0] + w[1] + w[2] + w[3]) / (4 * step))
    }
  }
  finish(range: Range): Reading {
    // Flush the interpolation delay only, without inventing loudness blocks.
    for (let i = 0; i < 11; i++) {
      this.record(0, 0)
      this.total++
    }
    const n = this.blocks.length
    let sum = 0,
      count = 0,
      maximum = 0
    const bins = new Float64Array(Math.min(n, 180))
    const frames: number[] = []
    for (let i = 0; i < n; i++) {
      const value = this.blocks[i]
      const bin = Math.floor((i * bins.length) / n)
      if (frames[bin] === undefined || value > bins[bin]) {
        bins[bin] = value
        frames[bin] = range.a + 3 * i + 6
      }
      maximum = Math.max(maximum, value)
      if (value > floor) {
        sum += value
        count++
      }
    }
    const gate = count ? Math.max(floor, sum / count / 10) : floor
    let total = 0,
      gated = 0
    for (const value of this.blocks)
      if (value > gate) {
        total += value
        gated++
      }
    return {
      range,
      integrated: gated ? lufs(total / gated) : null,
      momentary: maximum ? lufs(maximum) : null,
      samplePeak: db(this.sample),
      truePeak: db(this.max),
      peakFrame: this.max
        ? Math.min(range.b - 1, range.a + Math.max(0, Math.floor(this.peakAt / SPF)))
        : null,
      blocks: n,
      gated,
      frames,
      history: Array.from(bins, (v) => (v ? lufs(v) : null)),
    }
  }
}

export function loudnessGain(p: Project, r: Reading, target: number, ceiling: number) {
  if (r.integrated === null || r.truePeak === null) return
  if (
    !Number.isFinite(target) ||
    target < -36 ||
    target > -5 ||
    !Number.isFinite(ceiling) ||
    ceiling < -12 ||
    ceiling > 0
  )
    throw Error('목표 음량과 피크 상한을 확인하세요.')
  const current = p.mixer?.master?.gain ?? 0
  const desired = Math.round((current + target - r.integrated) * 10) / 10
  const safe = Math.floor((current + ceiling - r.truePeak) * 10) / 10
  const gain = Math.max(-60, Math.min(12, safe, desired))
  return {
    current,
    gain,
    expected: r.integrated + gain - current,
    peak: r.truePeak + gain - current,
    limited: gain !== desired,
    unsafe: gain > safe,
  }
}

export const unit = (n: number | null) => (n === null ? '—' : n.toFixed(1).replace('-', '−'))
export const measurement = (r: Reading) =>
  '통합 ' + unit(r.integrated) + ' LUFS · 트루 피크 ' + unit(r.truePeak) + ' dBTP'
