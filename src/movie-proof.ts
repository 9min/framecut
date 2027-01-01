import { editTicks, outputTiming, videoTicks, type FrameRate } from './output-rates.ts'
import type { Range } from './model.ts'

// Retain the delivery clock only. A ready file no longer needs the render project or its originals.
export function movieClock(fps: FrameRate, span: Range) {
  const { ticks, count } = outputTiming(fps, span.b - span.a)
  return { fps, ticks, count, start: span.a }
}
export type MovieClock = ReturnType<typeof movieClock>
export function movieIndex(clock: MovieClock, seconds: number) {
  // The video element's timestamps can be rounded to microseconds.
  return Math.min(clock.count - 1, Math.max(0, Math.floor((seconds * videoTicks + 0.5) / clock.ticks)))
}
export function movieSeek(clock: MovieClock, index: number) {
  // Seek inside a presentation interval so a rounded timestamp cannot land on the previous picture.
  return index === 0 ? 0 : ((index + 0.5) * clock.ticks) / videoTicks
}
export function editPosition(clock: MovieClock, index: number) {
  return clock.start + Math.floor((index * clock.ticks) / editTicks)
}
