import { FPS } from './primitives.ts'

// All supported rates (including the 1000/1001 family) divide 120000
// ticks per second exactly. UI numbers are labels, never a playback clock.
export const outputRates = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60] as const
export type FrameRate = (typeof outputRates)[number]
export const isOutputRate = (rate: number): rate is FrameRate => outputRates.includes(rate as FrameRate)
export const minMbps = 0.5
export const maxMbps = 120
export const isBitrateMbps = (n: number) =>
  typeof n === 'number' && n >= minMbps && n <= maxMbps && Number.isInteger(n * 10)
export const videoTicks = 120000
export const editTicks = videoTicks / FPS
export function outputTiming(label: FrameRate, length: number) {
  if (
    !isOutputRate(label) ||
    !Number.isSafeInteger(length) ||
    length < 0 ||
    !Number.isSafeInteger(length * editTicks)
  )
    throw Error('출력 프레임 속도와 구간을 확인하세요.')
  const ticks = Math.round(videoTicks / label)
  const rate = videoTicks / ticks
  const step = ticks / editTicks
  const count = Math.ceil((length * editTicks) / ticks)
  return { rate, step, count, ticks }
}
export function strideTicks(step: number) {
  const ticks = Math.round(step * editTicks)
  if (ticks <= 0 || !Number.isSafeInteger(ticks) || Math.abs(ticks - step * editTicks) > 1e-6)
    throw Error('지원하지 않는 프레임 간격입니다.')
  return ticks
}

export function displayDuration(ticks: number) {
  const ms = Math.round((ticks * 1000) / videoTicks)
  const pad = (n: number, size = 2) => String(n).padStart(size, '0')
  return (
    [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60]
      .map((n) => pad(n))
      .join(':') +
    '.' +
    pad(ms % 1000, 3)
  )
}
