// The static targets are sorted once at the start of the drag. Only the
// two neighbors of each edge and the current playhead can be closest.
export function snapOffset(targets: number[], edges: number[], delta: number, head: number, radius: number) {
  let best: { frame: number; delta: number } | undefined
  function consider(frame: number | undefined, edge: number) {
    if (frame === undefined) return
    const distance = Math.abs(frame - edge - delta)
    if (distance < radius) {
      radius = distance
      best = { frame, delta: frame - edge }
    }
  }
  for (const edge of edges) {
    const center = edge + delta
    let lo = 0,
      hi = targets.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (targets[mid] < center) lo = mid + 1
      else hi = mid
    }
    consider(targets[lo - 1], edge)
    consider(targets[lo], edge)
  }
  for (const edge of edges) consider(head, edge)
  return best
}
