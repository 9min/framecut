import type { SamplePhoto } from './balance.ts'
import { gains, type Tone } from './tone.ts'

export type MatchMode = 'all' | 'light' | 'color'
export type MatchSettings = { mode: MatchMode; strength: number }
export type ColorTask = MatchSettings & {
  type: 'colorFrames'
  id: string
  frame: number
  reference: number | ImageData
}
export type ColorChange = { temperature: number; tint: number; exposure: number; highlights?: number }
export type ColorResult = {
  before: ImageData
  after: ImageData
  patch: ColorChange
  limited: boolean
  protectedRange: boolean
}

const linear = Array.from({ length: 256 }, (_, i) => {
  const a = i / 255
  return a <= 0.04045 ? a / 12.92 : ((a + 0.055) / 1.055) ** 2.4
})
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))

// Trimming the distribution of each linear channel keeps specular
// highlights and deep shadows from deciding the entire correction.
function typical(hist: Uint32Array, total: number) {
  let count = 0,
    sum = 0
  const drop = Math.floor(total * 0.15)
  for (let i = 0; i < 256; i++) {
    const next = count + hist[i]
    const weight = Math.max(0, Math.min(next, total - drop) - Math.max(count, drop))
    sum += linear[i] * weight
    count = next
  }
  return Math.max(linear[5], sum / (total - 2 * drop))
}
export function channelLevels(photo: SamplePhoto) {
  const r = new Uint32Array(256),
    g = new Uint32Array(256),
    b = new Uint32Array(256)
  let count = 0,
    visible = 0,
    high = 0,
    low = 0
  const data = photo.data
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 192) continue
    const x = data[i],
      y = data[i + 1],
      z = data[i + 2]
    visible++
    if (Math.max(x, y, z) >= 251) high++
    if (Math.max(x, y, z) <= 6) low++
    if (Math.max(x, y, z) < 18 || Math.min(x, y, z) > 246) continue
    r[x]++
    g[y]++
    b[z]++
    count++
  }
  if (count < 16 || count < photo.width * photo.height * 0.08)
    throw Error('비교할 중간 밝기 영역이 부족합니다. 다른 장면을 선택하세요.')
  return {
    r: typical(r, count),
    g: typical(g, count),
    b: typical(b, count),
    high: high / visible,
    low: low / visible,
  }
}
type Levels = { r: number; g: number; b: number }
export function protectedLevels(
  before: ReturnType<typeof channelLevels>,
  after: ReturnType<typeof channelLevels>,
) {
  // Budget new clipped highlights and lost near-blacks separately. Do not
  // let highlights already clipped in the reference expand that budget.
  return after.high <= before.high + 0.01 && after.low <= before.low + 0.01
}
const luminance = (c: Levels) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b
function distance(current: Levels, reference: Levels) {
  const r = Math.log2(reference.r / current.r)
  const g = Math.log2(reference.g / current.g)
  const b = Math.log2(reference.b / current.b)
  return {
    r,
    g,
    b,
    blue: (r - b) / 2,
    magenta: (r + b) / 2 - g,
    light: Math.log2(luminance(reference) / luminance(current)),
  }
}
export function difference(current: Levels, reference: Levels, mode: MatchMode) {
  const d = distance(current, reference)
  return mode === 'light'
    ? Math.abs(d.light)
    : mode === 'color'
      ? Math.hypot(d.blue, d.magenta)
      : Math.hypot(d.r, d.g, d.b)
}

// At the white point, the editor maps 80 highlight units to one stop.
// Compensate the channel most at risk while leaving the shadows alone.
export function rollOff(tone: Tone, patch: ColorChange) {
  const a = gains(tone),
    b = gains(patch)
  const extra = Math.log2(Math.max(b.r / a.r, b.g / a.g, b.b / a.b))
  const from = tone.highlights ?? 0
  if (extra <= 0.025 || from <= -100) return
  const highlights = clamp(Math.round(from - Math.min(80, extra * 84)), -100, 100)
  return { ...patch, highlights }
}

export function colorSuggestion(
  tone: Tone,
  current: Levels,
  reference: Levels,
  { mode, strength }: MatchSettings,
) {
  if (
    !Number.isFinite(strength) ||
    strength < 1 ||
    strength > 100 ||
    !['all', 'color', 'light'].includes(mode)
  )
    throw Error('색 맞추기 모드와 강도를 확인하세요.')
  const d = distance(current, reference)
  const original = gains(tone)
  const targetEV = Math.log2(
    luminance({ r: original.r * 2 ** d.r, g: original.g * 2 ** d.g, b: original.b * 2 ** d.b }),
  )
  const t = tone.temperature ?? 0,
    m = tone.tint ?? 0,
    e = tone.exposure ?? 0
  let limited = false
  function adjust(from: number, delta: number, limit: number, range: number, scale = 1) {
    if (!delta) return from
    const requested = from + (delta * strength) / 100
    const value = clamp(requested, Math.max(-limit, from - range), Math.min(limit, from + range))
    if (Math.abs(requested - value) > 0.0001) limited = true
    return Math.round(value * scale) / scale
  }
  const patch = {
    temperature: adjust(t, mode === 'light' ? 0 : d.blue * 100, 100, 55),
    tint: adjust(m, mode === 'light' ? 0 : d.magenta * 100, 100, 55),
    exposure: adjust(e, mode === 'color' ? 0 : mode === 'light' ? d.light : targetEV - e, 4, 2, 100),
  }
  return { patch, limited }
}
