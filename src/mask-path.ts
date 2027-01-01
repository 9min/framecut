import type { Clip, Project } from './model.ts'
import { layout, isVideo } from './tracks.ts'
import { outlineBox } from './track-outline.ts'
import { pose } from './motion.ts'

type Center = { x: number; y: number }
export type MaskRegion = Center & { width: number; height: number }
export type Shape = 'ellipse' | 'round' | 'none' | 'polygon'
export type MaskPath = {
  type: 'maskPath'
  id: string
  width: number
  height: number
  shape: Shape
  points: (Center & { frame: number })[]
  replace?: boolean
  pixelSize?: number
}
export type MaskTask = {
  type: 'trackMask'
  target: Clip
  region: MaskRegion
  anchor: number
  shape: Shape
  replace?: boolean
}
export type TrackingResult = { anchor: number; checked: number; score: number; weakest: number; keys: number }

export function maskSource(p: Project, c: Clip): Project {
  if (!c.adjustment || !isVideo(c.lane) || c.disabled || p.muted[c.lane] || p.locks[c.lane])
    throw Error('보이는 트랙에서 잠기지 않은 조정 레이어를 선택하세요.')
  const order = layout(p).order
  const lower = new Set(order.slice(order.indexOf(c.lane) + 1).filter(isVideo))
  const clips = p.clips.filter((s) => isVideo(s.lane) && lower.has(s.lane))
  if (
    !clips.some(
      (s) =>
        !s.adjustment &&
        !s.disabled &&
        !p.muted[s.lane] &&
        s.start < c.start + c.len &&
        s.start + s.len > c.start,
    )
  )
    throw Error('조정 레이어 아래에 추적할 영상을 놓으세요.')
  return { ...p, clips, notes: undefined, focus: undefined }
}

export function maskRegion(c: Clip, frame: number): MaskRegion {
  const r = c.grade?.crop
  const a = pose(c, frame)
  const left = r?.left ?? 0,
    top = r?.top ?? 0,
    right = r?.right ?? 0,
    bottom = r?.bottom ?? 0
  if (c.grade?.polygon) {
    const box = outlineBox(c.grade.polygon)
    const scaleX = ((100 - left - right) * a.scale) / 10000
    const scaleY = ((100 - top - bottom) * a.scale) / 10000
    return {
      x: 50 + a.x + ((left - 50) * a.scale) / 100 + (box.left + box.width / 2) * scaleX,
      y: 50 + a.y + ((top - 50) * a.scale) / 100 + (box.top + box.height / 2) * scaleY,
      width: box.width * scaleX,
      height: box.height * scaleY,
    }
  }
  return {
    x: 50 + a.x + ((left - right) * a.scale) / 200,
    y: 50 + a.y + ((top - bottom) * a.scale) / 200,
    width: ((100 - left - right) * a.scale) / 100,
    height: ((100 - top - bottom) * a.scale) / 100,
  }
}
export function maskReplacement(c: Clip, shape?: Shape) {
  return (!!c.grade?.polygon && shape !== 'polygon') || !!c.motion?.length || c.angle !== 0 || c.scale !== 100
}

export function applyPath(c: Clip, a: MaskPath): Partial<Clip> {
  if (!c.adjustment) throw Error('마스크 경로는 조정 레이어에서 사용하세요.')
  if (maskReplacement(c, a.shape) && !a.replace)
    throw Error('기존 모션과 회전·크기, 다각형 영역을 교체할지 확인하세요.')
  if (
    ![a.width, a.height].every((v) => v >= 2 && v <= 100) ||
    !['ellipse', 'round', 'none', 'polygon'].includes(a.shape) ||
    !a.points.length ||
    a.points.length > 2000
  )
    throw Error('영역 크기와 마스크 경로를 확인하세요.')
  const padX = (100 - a.width) / 2,
    padY = (100 - a.height) / 2
  const grade = {
    ...c.grade,
    ...(a.pixelSize !== undefined ? { pixelSize: a.pixelSize } : {}),
    matte: a.shape === 'polygon' ? undefined : a.shape,
    polygon: a.shape === 'polygon' ? outlineBox(c.grade?.polygon).shape : undefined,
    crop: { left: padX, right: padX, top: padY, bottom: padY },
  }
  let previous = c.start - 1
  const motion = a.points.map(({ frame, x, y }) => {
    if (
      !Number.isInteger(frame) ||
      frame <= previous ||
      frame >= c.start + c.len ||
      !(x >= 0 && x <= 100 && y >= 0 && y <= 100)
    )
      throw Error('마스크 경로는 클립 안에서 시간순으로 입력하세요.')
    previous = frame
    return {
      frame: c.offset + frame - c.start,
      x: x - 50,
      y: y - 50,
      scale: 100,
      angle: 0,
      opacity: c.opacity,
      curve: 'linear' as const,
    }
  })
  const { x, y } = motion[0]
  return { grade, x, y, scale: 100, angle: 0, motion: motion.length > 1 ? motion : undefined }
}
