export const scopeModes = ['waveform', 'parade', 'vectorscope', 'histogram'] as const
export type ScopeMode = (typeof scopeModes)[number]
export const scopeNames = {
  waveform: '밝기 파형',
  parade: 'RGB 퍼레이드',
  histogram: '히스토그램',
  vectorscope: '벡터스코프',
}
export type ScopeStats = {
  min: number
  max: number
  mean: number
  black: number
  white: number
  samples: number
}
export type ScopeReading = ScopeStats & { mode: ScopeMode; frame: number; half: boolean }
export type ScopeRequest = { mode: ScopeMode; frame: number; half: boolean; image: ImageBitmap }
export type ScopeResult = { reading: ScopeReading; pixels: Uint8ClampedArray<ArrayBuffer>; width: number }
