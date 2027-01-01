import { layout, isVideo } from './tracks.ts'
import { stop, type Clip, type Project } from './model.ts'
import { neutralTone } from './tone.ts'

export type Point = { x: number; y: number; size: number }
export type SamplePhoto = Pick<ImageData, 'data' | 'width' | 'height'>

export function sampleSource(p: Project, c: Clip, frame: number): Project {
  if (!isVideo(c.lane) || p.locks[c.lane] || p.muted[c.lane] || c.disabled)
    throw Error('잠기지 않은 트랙의 보이는 영상이나 조정 레이어를 선택하세요.')
  if (!Number.isSafeInteger(frame) || frame < c.start || frame >= stop(c))
    throw Error('선택한 클립 안에 재생 위치를 두세요.')
  const order = layout(p).order
  const below = new Set(order.slice(order.indexOf(c.lane) + 1).filter(isVideo))
  // Retain spatial edits, keys, mosaic and masks. Remove only this layer's
  // color correction. Lower layers retain their existing corrections.
  const target: Clip = {
    ...c,
    ...neutralTone,
    blend: undefined,
    brightness: 100,
    contrast: 100,
    saturation: 100,
    exit: undefined,
    grade: c.grade ? { ...c.grade, look: undefined } : undefined,
  }
  const layers =
    c.adjustment || (c.blend && c.blend !== 'normal')
      ? p.clips.filter((s) => isVideo(s.lane) && below.has(s.lane))
      : []
  return { ...p, clips: [...layers, target], notes: undefined, focus: undefined }
}

const linear = Float64Array.from({ length: 256 }, (_, i) => {
  const v = i / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
})
const percent = (v: number) => Math.min(100, Math.max(-100, Math.round(v * 100)))
export function sampleBox({ width, height }: SamplePhoto, { x, y, size }: Point) {
  if (![x, y, size].every(Number.isFinite) || x < 0 || y < 0 || x > 100 || y > 100 || size < 1 || size > 20)
    throw Error('위치는 0~100%, 표본 크기는 1~20%로 지정하세요.')
  const r = Math.floor((Math.min(width, height) * size) / 200)
  const cx = Math.round(((width - 1) * x) / 100),
    cy = Math.round(((height - 1) * y) / 100)
  return {
    left: Math.max(0, cx - r),
    right: Math.min(width, cx + r + 1),
    top: Math.max(0, cy - r),
    bottom: Math.min(height, cy + r + 1),
  }
}
export function whiteBalance(photo: SamplePhoto, point: Point) {
  const { left, right, top, bottom } = sampleBox(photo, point)
  const bytes = photo.data
  let r = 0,
    g = 0,
    b = 0,
    count = 0
  for (let y = top; y < bottom; y++)
    for (let x = left; x < right; x++) {
      const i = 4 * (photo.width * y + x)
      const a = bytes[i],
        d = bytes[i + 1],
        c = bytes[i + 2]
      const max = Math.max(a, d, c)
      if (bytes[i + 3] < 250 || max < 24 || max >= 250 || Math.min(a, d, c) < 5) continue
      r += linear[a]
      g += linear[d]
      b += linear[c]
      count++
    }
  if (!count || count * 2 < (right - left) * (bottom - top))
    throw Error('너무 어둡거나 색 정보가 부족합니다. 빛이 고르게 닿은 회색이나 흰색을 선택하세요.')
  // Match red and blue at the geometric mean. Match green to that same
  // neutral point. The renderer normalizes the resulting gains for luminance.
  const t = Math.log2(b / r) / 2,
    m = Math.log2(g / Math.sqrt(r * b))
  return { temperature: percent(t), tint: percent(m), limited: Math.abs(t) > 1 || Math.abs(m) > 1, count }
}
