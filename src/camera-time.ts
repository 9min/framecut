// a and b are absolute frames on the untrimmed master source. delta is the
// extra camera's offset at a. Its offset at b is delta + change.
export type Drift = { a: number; b: number; change: number }
export type Angle = { id: string; delta: number; drift?: Drift }
const maxShift = 2592000
export function validAngle(angle: Angle, masterFrames: number) {
  if (!angle || !Number.isSafeInteger(angle.delta) || Math.abs(angle.delta) > maxShift) return false
  const d = angle.drift
  if (d === undefined) return true
  return (
    !!d &&
    [d.a, d.b, d.change].every(Number.isSafeInteger) &&
    d.a >= 0 &&
    d.a < d.b &&
    d.b < masterFrames &&
    d.change !== 0 &&
    Math.abs(d.change) < d.b - d.a &&
    Math.abs(angle.delta + d.change) <= maxShift
  )
}
export function sameAngle(x: Angle, y: Angle) {
  return (
    x.id === y.id &&
    x.delta === y.delta &&
    x.drift?.a === y.drift?.a &&
    x.drift?.b === y.drift?.b &&
    x.drift?.change === y.drift?.change
  )
}
function mapped(d: Drift, f: number) {
  return f + Math.round(((f - d.a) * d.change) / (d.b - d.a))
}
// At integer cuts choose the nearest source frame. Interpolate between the
// same edit points for 60p and fractional output without running backwards.
export function cameraFrame(angle: Angle, f: number) {
  const d = angle.drift
  if (!d) return f + angle.delta
  const n = Math.floor(f),
    left = mapped(d, n)
  return angle.delta + left + (n === f ? 0 : (mapped(d, n + 1) - left) * (f - n))
}
export function validSpan(angle: Angle, offset: number, len: number, frames: number) {
  return cameraFrame(angle, offset) >= 0 && cameraFrame(angle, offset + len - 1) < frames
}
// Return start inclusive and end exclusive on the master. A slow camera
// can repeat a frame, so solving the inverse slope with round() loses cuts.
export function cameraSpan(angle: Angle, a: number, b: number, frames: number) {
  const bound = (target: number) => {
    if (!angle.drift) return Math.min(b, Math.max(a, target - angle.delta))
    let lo = a,
      hi = b
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2)
      if (cameraFrame(angle, mid) < target) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  return { a: bound(0), b: bound(frames) }
}
// Re-anchor an existing calibration to the visible run for manual edits.
export function calibrate(angle: Angle, a: number, b: number, first: number, last: number): Angle {
  const change = last - first
  if (!change) return { id: angle.id, delta: first }
  const next = { id: angle.id, delta: first, drift: { a, b, change } }
  if (!validAngle(next, b + 1)) throw Error('앞뒤 싱크 차이를 줄이거나 두 지점 사이를 더 넓게 잡으세요.')
  return next
}
