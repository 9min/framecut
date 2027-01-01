import type { Clip, Asset } from './model.ts'
import { pose } from './motion.ts'

export type Vertex = { x: number; y: number }
export const maxVertices = 64
export function percent(n: number) {
  return Math.min(100, Math.max(0, Math.round(n * 100) / 100))
}
function side(a: Vertex, b: Vertex, c: Vertex) {
  const v = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
  return Math.abs(v) < 1e-8 ? 0 : Math.sign(v)
}
function intersects(a: Vertex, b: Vertex, c: Vertex, d: Vertex) {
  if (
    Math.min(a.x, b.x) > Math.max(c.x, d.x) ||
    Math.max(a.x, b.x) < Math.min(c.x, d.x) ||
    Math.min(a.y, b.y) > Math.max(c.y, d.y) ||
    Math.max(a.y, b.y) < Math.min(c.y, d.y)
  )
    return false
  return side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0
}
export function polygonIssue(points: Vertex[]) {
  if (!Array.isArray(points) || points.length < 3 || points.length > maxVertices)
    return '점 3~64개로 영역을 만드세요.'
  for (const v of points)
    if (!v || ![v.x, v.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 100))
      return '점의 좌표는 0~100% 사이여야 합니다.'
  let twice = 0
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length]
    if (a.x === b.x && a.y === b.y) return '겹친 점을 옮기거나 지우세요.'
    twice += a.x * b.y - a.y * b.x
    for (let j = i + 2; j < points.length; j++) {
      if (i === 0 && j === points.length - 1) continue
      if (intersects(a, b, points[j], points[(j + 1) % points.length]))
        return '마스크 선이 교차합니다. 점 위치를 조절하세요.'
    }
  }
  return Math.abs(twice) < 0.001 ? '영역이 너무 작습니다. 점의 간격을 넓히세요.' : ''
}

// Exactly invert the clip's fit, crop, scale, rotation and translation.
// The saved vertices are relative to the cropped source at every resolution.
export function polygonSpace(
  c: Clip,
  frame: number,
  w: number,
  h: number,
  asset?: Pick<Asset, 'width' | 'height'>,
) {
  const m = pose(c, frame)
  const cos = Math.cos((m.angle * Math.PI) / 180),
    sin = Math.sin((m.angle * Math.PI) / 180)
  const r = c.grade?.crop ?? { left: 0, right: 0, top: 0, bottom: 0 }
  const fit = asset && asset.width && asset.height ? Math.min(w / asset.width, h / asset.height) : 0
  const width = ((asset && fit ? asset.width * fit : w) * m.scale) / 100
  const height = ((asset && fit ? asset.height * fit : h) * m.scale) / 100
  const originX = w * (0.5 + m.x / 100),
    originY = h * (0.5 + m.y / 100)
  const sx = (100 - r.left - r.right) / 100,
    sy = (100 - r.top - r.bottom) / 100
  function screen(p: Vertex) {
    const x = width * ((r.left + p.x * sx) / 100 - 0.5),
      y = height * ((r.top + p.y * sy) / 100 - 0.5)
    return { x: originX + cos * x - sin * y, y: originY + sin * x + cos * y }
  }
  function local(px: number, py: number) {
    const x = px - originX,
      y = py - originY
    return {
      x: percent((50 + (100 * (cos * x + sin * y)) / width - r.left) / sx),
      y: percent((50 + (100 * (cos * y - sin * x)) / height - r.top) / sy),
    }
  }
  return { screen, local }
}
export function translatePolygon(points: Vertex[], dx: number, dy: number) {
  const x = points.map((v) => v.x),
    y = points.map((v) => v.y)
  dx = Math.max(-Math.min(...x), Math.min(100 - Math.max(...x), dx))
  dy = Math.max(-Math.min(...y), Math.min(100 - Math.max(...y), dy))
  return points.map((v) => ({ x: percent(v.x + dx), y: percent(v.y + dy) }))
}
