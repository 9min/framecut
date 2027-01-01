import type { ScopeMode, ScopeStats } from './scope-types.ts'

// Display-referred preview RGB, full-range 8-bit Y' with Rec.709 weights.
const luma = (r: number, g: number, b: number) => (2126 * r + 7152 * g + 722 * b) / 10000
export function chroma(r: number, g: number, b: number, y = luma(r, g, b)) {
  // Positive Cb points right, positive Cr points up. Leave room for labels.
  return [
    Math.round(128 + (94 * (b - y)) / (255 * 0.9278)),
    Math.round(128 - (94 * (r - y)) / (255 * 0.7874)),
  ]
}
export const scopeWidth = (mode: ScopeMode) => (mode === 'parade' ? 384 : 256)

// One count per bin. The waveform preserves the horizontal sample position.
// Histograms and parade use separate planes to avoid channel collisions.
export function measureScope(mode: ScopeMode, rgba: Uint8ClampedArray, w: number) {
  if (!Number.isInteger(w) || w < 1 || !rgba.length || rgba.length % (4 * w))
    throw Error('올바른 미리보기 화면이 필요합니다.')
  const width = scopeWidth(mode)
  const counts = new Uint32Array(mode === 'histogram' ? 768 : width * 256)
  let min = 255,
    max = 0,
    sum = 0,
    black = 0,
    white = 0
  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i],
      g = rgba[i + 1],
      b = rgba[i + 2]
    const raw = luma(r, g, b)
    const y = Math.round(raw)
    min = Math.min(min, y)
    max = Math.max(max, y)
    sum += raw
    if (y === 0) black++
    if (y === 255) white++
    switch (mode) {
      case 'waveform': {
        const x = Math.floor((((i / 4) % w) * 256) / w)
        counts[(255 - y) * width + x]++
        break
      }
      case 'parade': {
        const x = Math.floor((((i / 4) % w) * 128) / w)
        counts[(255 - r) * width + x]++
        counts[(255 - g) * width + x + 128]++
        counts[(255 - b) * width + x + 256]++
        break
      }
      case 'vectorscope': {
        const [x, row] = chroma(r, g, b, raw)
        counts[row * width + x]++
        break
      }
      case 'histogram':
        counts[r]++
        counts[g + 256]++
        counts[b + 512]++
    }
  }
  const samples = rgba.length / 4
  const stats: ScopeStats = { min, max, mean: Math.round((10 * sum) / samples) / 10, black, white, samples }
  return { counts, stats, width }
}

export function paintScope(mode: ScopeMode, counts: Uint32Array, width: number) {
  const pixels = new Uint8ClampedArray(width * 256 * 4)
  const colors = [
    [255, 96, 113],
    [80, 237, 158],
    [100, 154, 255],
  ]
  if (mode === 'histogram') {
    let peak = 1
    for (const n of counts) peak = Math.max(peak, n)
    for (let j = 0; j < counts.length; j++) {
      if (!counts[j]) continue
      const height = Math.ceil(250 * Math.sqrt(counts[j] / peak))
      const c = colors[j >> 8]
      for (let y = 0; y < height; y++) {
        const index = 4 * ((255 - y) * width + (j % 256))
        const gain = y === height - 1 ? 1 : 0.56
        for (let k = 0; k < 3; k++) pixels[index + k] += gain * c[k]
        pixels[index + 3] = 255
      }
    }
    return pixels
  }
  const white = [210, 242, 249],
    mint = [88, 241, 194]
  for (let j = 0; j < counts.length; j++) {
    if (!counts[j]) continue
    const color =
      mode === 'waveform' ? white : mode === 'vectorscope' ? mint : colors[Math.floor((j % width) / 128)]
    const index = j * 4
    pixels[index] = color[0]
    pixels[index + 1] = color[1]
    pixels[index + 2] = color[2]
    pixels[index + 3] = Math.min(255, 68 + Math.log2(1 + counts[j]) * 31)
  }
  return pixels
}
