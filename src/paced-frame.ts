import { FPS } from './primitives.ts'

// Use the display interval to break ties near audio frame boundaries.
// Seeks, clock jumps and the end follow audio exactly.
export function pacedFrame(
  at: number,
  last: number,
  elapsedMs: number | undefined,
  end: number,
  rate: number = FPS,
  audioDelta?: number,
) {
  const current = Math.floor(at + 1e-8)
  const next = last + 1
  // During pre-roll the first frame is ready before the audio starts. The
  // last refresh can land just before zero and the next one after frame 1.
  if (elapsedMs === undefined)
    return rate === 60 && next < end && at > next - 0.25 && at < next ? next : current
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0 || next >= end || current >= end) return current
  const skew = at - next
  // At one picture per refresh, an on-time callback may read a different
  // audio quantum than its neighbour. Average the current and previous
  // readings projected to this refresh. Cap correction at 1/8 frame and
  // never carry it across frames, stalls or suspended audio.
  if (rate === 60 && (skew <= -0.25 || skew >= 1)) {
    const periods = (elapsedMs * rate) / 1000
    if (periods >= 0.875 && periods <= 1.125) {
      // A normal 128-sample clock quantum at 44.1/48 kHz can account for
      // up to 0.18 of a 60 fps picture without any scheduling jitter.
      const delta = audioDelta ?? periods
      const error = periods - delta
      const correction =
        delta > 0 && Math.abs(error) > 0.18 ? Math.max(-0.125, Math.min(0.125, error / 2)) : 0
      if (skew + correction > -0.25 && skew + correction < 1.25) return next
    }
  }
  if (Math.abs(skew) >= 0.25) return current
  // A 60 fps picture can last one or two refreshes on a 90 Hz display.
  // For this cadence accept a single refresh above half a picture interval
  // when the audio clock is already within a quarter frame of the cut.
  const interval = rate === 60 ? 9 / 16 : 7 / 8
  return elapsedMs >= (1000 / rate) * interval ? next : last
}
