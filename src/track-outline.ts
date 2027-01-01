import type { Vertex } from './polygon.ts'

// Store an equivalent shape in a tight local box. The tracker writes only
// center positions, so each landmark keeps its original local coordinates.
export function outlineBox(vertices?: Vertex[]) {
  if (!vertices) throw Error('먼저 조정 레이어에 다각형 마스크를 그리세요.')
  const xs = vertices.map((p) => p.x),
    ys = vertices.map((p) => p.y)
  const left = Math.min(...xs),
    top = Math.min(...ys)
  const width = Math.max(...xs) - left,
    height = Math.max(...ys) - top
  if (!(width > 0 && height > 0)) throw Error('추적할 다각형의 크기를 확인하세요.')
  const shape = vertices.map((p) => ({
    x: 100 * ((p.x - left) / width),
    y: 100 * ((p.y - top) / height),
  }))
  return { left, top, width, height, shape }
}

export function insideOutline(points: Vertex[], x: number, y: number) {
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i],
      b = points[j]
    if (a.y > y !== b.y > y && x < a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y)) inside = !inside
  }
  return inside
}
