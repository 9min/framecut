import { FPS } from './primitives.ts'

// Pick between the current and next picture only, using the display
// interval to break ties near the audio clock's next frame boundary.
// The first picture, seeks, clock jumps and the end follow audio exactly.
export function pacedFrame(at: number, last: number, elapsedMs: number, end: number) {
  const current = Math.floor(at + 1e-8)
  const next = last + 1
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0 || next >= end || current >= end) return current
  const skew = at - next
  if (Math.abs(skew) >= 0.25) return current
  // Allow up to an eighth of a frame of jitter in display timestamps.
  return elapsedMs >= (1000 / FPS) * (7 / 8) ? next : last
}
