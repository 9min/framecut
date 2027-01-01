import { lowerBound } from './markers.ts'
// Keep stationary clip edges and reusable marker points in separate sorted
// arrays. Preserve ties from a single sorted list (lower frame first).
export function snapOffset(
  targets: number[],
  edges: number[],
  delta: number,
  head: number,
  radius: number,
  markers: number[] = [],
) {
  let best: { frame: number; delta: number } | undefined
  function consider(frame: number, edge: number) {
    const distance = Math.abs(frame - edge - delta)
    if (distance < radius) {
      radius = distance
      best = { frame, delta: frame - edge }
    }
  }
  for (const edge of edges) {
    const center = edge + delta
    const i = lowerBound(targets, center)
    const j = lowerBound(markers, center)
    consider(Math.max(targets[i - 1] ?? -Infinity, markers[j - 1] ?? -Infinity), edge)
    consider(Math.min(targets[i] ?? Infinity, markers[j] ?? Infinity), edge)
  }
  for (const edge of edges) consider(head, edge)
  return best
}
