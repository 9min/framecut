import { SR } from './primitives.ts'

export type Equalizer = {
  lowCut: number
  low: number
  mid: number
  frequency: number
  q: number
  high: number
  bypass: boolean
}
export const neutralEQ: Equalizer = {
  lowCut: 0,
  low: 0,
  mid: 0,
  frequency: 2400,
  q: 1,
  high: 0,
  bypass: false,
}
export const eqPresets = {
  speech: { ...neutralEQ, lowCut: 80, low: -1.5, mid: 3, frequency: 2600, q: 0.9, high: 1 },
  rumble: { ...neutralEQ, lowCut: 100 },
  warm: { ...neutralEQ, lowCut: 50, low: 2, mid: -1.5, frequency: 3300, q: 1, high: -1 },
  soften: { ...neutralEQ, mid: -3.5, frequency: 5900, q: 2, high: -1 },
}
export const eqNames: Record<keyof typeof eqPresets, string> = {
  speech: '대사 선명하게',
  rumble: '저음 잡음 줄이기',
  warm: '따뜻한 목소리',
  soften: '날카로운 소리 줄이기',
}
export function validEQ(x: Equalizer) {
  const inRange = (n: number, a: number, b: number) => Number.isFinite(n) && n >= a && n <= b
  return (
    !!x &&
    typeof x === 'object' &&
    !Array.isArray(x) &&
    Object.keys(x).every((key) => Object.hasOwn(neutralEQ, key)) &&
    (x.lowCut === 0 || inRange(x.lowCut, 40, 250)) &&
    [x.low, x.mid, x.high].every((n) => inRange(n, -12, 12)) &&
    inRange(x.frequency, 200, 6500) &&
    inRange(x.q, 0.3, 4) &&
    typeof x.bypass === 'boolean'
  )
}
export function activeEQ(x?: Equalizer): x is Equalizer {
  return !!(x && !x.bypass && (x.lowCut || x.low || x.mid || x.high))
}

// Normalized biquads from the W3C Audio EQ Cookbook, at the mixer's rate.
// Shelf slope S=1. The high-pass uses a second-order Butterworth response.
type Band = { b0: number; b1: number; b2: number; a1: number; a2: number }
function band(b0: number, b1: number, b2: number, a0: number, a1: number, a2: number): Band {
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 }
}
const omega = (hz: number) => (2 * Math.PI * hz) / SR
function shelf(high: boolean, db: number) {
  const w = omega(high ? 6000 : 150),
    a = 10 ** (db / 40),
    cos = Math.cos(w)
  const p = a + 1,
    m = a - 1,
    u = Math.sqrt(2 * a) * Math.sin(w)
  const sign = high ? 1 : -1,
    b = p + sign * m * cos,
    d = p - sign * m * cos
  return band(a * (b + u), -2 * a * (sign * m + p * cos), a * (b - u), d + u, 2 * (sign * m - p * cos), d - u)
}
export function eqBands(x: Equalizer) {
  const bands: Band[] = []
  if (!activeEQ(x)) return bands
  if (x.lowCut) {
    const w = omega(x.lowCut),
      c = Math.cos(w),
      s = Math.sin(w) * Math.SQRT1_2,
      b = (1 + c) / 2
    bands.push(band(b, -2 * b, b, 1 + s, -2 * c, 1 - s))
  }
  if (x.low) bands.push(shelf(false, x.low))
  if (x.mid) {
    const w = omega(x.frequency),
      a = 10 ** (x.mid / 40),
      v = -2 * Math.cos(w),
      s = Math.sin(w) / (2 * x.q)
    bands.push(band(1 + s * a, v, 1 - s * a, 1 + s / a, v, 1 - s / a))
  }
  if (x.high) bands.push(shelf(true, x.high))
  return bands
}
export function responseDB(bands: Band[], hz: number) {
  const w = omega(hz),
    c = Math.cos(w),
    s = Math.sin(w)
  const power = (u: number, v: number, w: number) => ((u + w) * c + v) ** 2 + ((u - w) * s) ** 2
  let gain = 1
  for (const b of bands) gain *= power(b.b0, b.b1, b.b2) / power(1, b.a1, b.a2)
  return 10 * Math.log10(gain)
}
export class EqualizerState {
  private bands
  constructor(settings: Equalizer) {
    this.bands = eqBands(settings).map((b) => ({ ...b, l1: 0, l2: 0, r1: 0, r2: 0 }))
  }
  // Process only a clip's own scratch PCM. Keep separate filter state for
  // the stereo channels, even across non-aligned decoder packet boundaries.
  process(pcm: Float32Array, end = pcm.length) {
    for (const b of this.bands) {
      const { b0, b1, b2, a1, a2 } = b
      let { l1, l2, r1, r2 } = b
      for (let j = 0; j < end; j += 2) {
        const l = pcm[j],
          r = pcm[j + 1],
          left = b0 * l + l1,
          right = b0 * r + r1
        l1 = b1 * l - a1 * left + l2
        l2 = b2 * l - a2 * left
        r1 = b1 * r - a1 * right + r2
        r2 = b2 * r - a2 * right
        pcm[j] = left
        pcm[j + 1] = right
      }
      b.l1 = l1
      b.l2 = l2
      b.r1 = r1
      b.r2 = r2
    }
  }
}
