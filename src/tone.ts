// Controls are relative corrections on decoded SDR pictures, not camera RAW metadata.
export const toneKeys = ['temperature', 'tint', 'exposure', 'highlights', 'shadows'] as const
export type ToneKey = (typeof toneKeys)[number]
export type Tone = Partial<Record<ToneKey, number>>
export const neutralTone = { temperature: 0, tint: 0, exposure: 0, highlights: 0, shadows: 0 }
export const hasTone = (c: Tone) => !!(c.temperature || c.tint || c.exposure || c.highlights || c.shadows)
export function validTone(c: Tone, video: boolean) {
  for (const key of toneKeys) {
    const n = c[key]
    if (n !== undefined && (!video || !Number.isFinite(n) || Math.abs(n) > (key === 'exposure' ? 4 : 100)))
      return false
  }
  return true
}
export function gains({ temperature = 0, tint = 0, exposure = 0, shadows = 0, highlights = 0 }: Tone) {
  // Opposite red/blue gains, with green shifted separately. Preserve the
  // linear luminance of neutral gray when changing the white balance.
  const r = 2 ** (temperature / 100),
    g = 2 ** (-tint / 100),
    b = 1 / r
  const factor = 2 ** exposure / (0.2126 * r + 0.7152 * g + 0.0722 * b)
  return { r: r * factor, g: g * factor, b: b * factor, low: shadows / 80, high: highlights / 80 }
}
