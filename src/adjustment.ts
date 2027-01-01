import { sky, vignette, type Gradient } from './gradient.ts'
import { clip, stop, type Project, type Clip } from './model.ts'
import { changeTracks, isVideo, layout, nextLane, type videos } from './tracks.ts'

type Recipe = { saturation: number; brightness: number; contrast: number; label: string; gradient?: Gradient }
export const recipes = {
  vignette: { label: '비네팅', saturation: 100, contrast: 100, brightness: 45, gradient: vignette },
  sky: { label: '하늘 보정', saturation: 112, contrast: 104, brightness: 72, gradient: sky },
  neutral: { label: '직접 조정', saturation: 100, contrast: 100, brightness: 100 },
  mono: { label: '흑백', saturation: 0, contrast: 100, brightness: 100 },
  vivid: { label: '선명하게', saturation: 125, contrast: 112, brightness: 104 },
  soft: { label: '부드럽게', saturation: 80, contrast: 86, brightness: 108 },
}
export function layerPreset(c: Clip, recipe: Recipe) {
  const { brightness, saturation, contrast, gradient } = recipe
  const patch: Partial<Clip> = { brightness, saturation, contrast }
  if (gradient || c.grade?.gradient) patch.grade = { ...c.grade, gradient }
  return patch
}
export function activeRecipe(c: Clip, r: Recipe) {
  return (
    !c.grade?.gradient?.keys &&
    c.contrast === r.contrast &&
    c.brightness === r.brightness &&
    c.saturation === r.saturation &&
    (r.gradient
      ? Object.entries(r.gradient).every(([k, v]) => c.grade?.gradient?.[k as keyof Gradient] === v)
      : !c.grade?.gradient)
  )
}
export type AdjustmentEdit = {
  type: 'adjustment'
  a: number
  b: number
  lane?: (typeof videos)[number]
  preset?: keyof typeof recipes
  opacity?: number
}

export function adjustmentTarget(p: Project, a: AdjustmentEdit) {
  const order = layout(p).order.filter(isVideo)
  const clear = (lane: (typeof videos)[number]) =>
    !p.locks[lane] &&
    !p.muted[lane] &&
    !p.clips.some((c) => c.lane === lane && c.start < a.b && stop(c) > a.a)
  if (a.lane) {
    if (!order.includes(a.lane) || !clear(a.lane))
      throw Error('지정한 영상 트랙의 잠금·표시와 빈 구간을 확인하세요.')
    return a.lane
  }
  if (order.length > 1 && clear(order[0])) return order[0]
  const next = nextLane(p, 'video')
  if (!isVideo(next)) throw Error('상단에 빈 영상 트랙을 확보하거나 원하는 트랙을 지정하세요.')
  return next
}
export function addAdjustment(p: Project, a: AdjustmentEdit) {
  const lane = adjustmentTarget(p, a)
  const q = layout(p).order.includes(lane) ? p : changeTracks(p, { type: 'track', lane, action: 'add' })
  const { brightness, contrast, saturation, gradient }: Recipe = recipes[a.preset ?? 'neutral']
  const layer: Clip = {
    ...clip(undefined, a.a, lane),
    adjustment: true,
    len: a.b - a.a,
    y: 0,
    text: '조정 레이어',
    color: 'purple',
    ...(gradient ? { grade: { gradient } } : {}),
    brightness,
    contrast,
    saturation,
    opacity: a.opacity ?? 100,
  }
  return { ...q, clips: [...p.clips, layer] }
}
export function checkLayer(targets: Set<string>, c: Clip) {
  if (
    c.adjustment !== true ||
    !isVideo(c.lane) ||
    c.asset !== '' ||
    c.clock ||
    c.visual ||
    c.exit ||
    c.grade?.chroma ||
    c.fadeIn ||
    c.fadeOut ||
    c.gain !== 0 ||
    c.muted ||
    c.opacity < 0 ||
    c.opacity > 100 ||
    typeof c.text !== 'string' ||
    !c.text.trim() ||
    targets.has(c.id)
  )
    throw Error('조정 레이어의 위치와 속성을 확인하세요. 영상 전환·크로마 키·소리는 지원하지 않습니다.')
}
