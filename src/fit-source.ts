import type { Asset, Range } from './model.ts'
import type { Clock } from './retime.ts'

export const fitMethods = ['sourceIn', 'sourceOut', 'speed', 'timelineIn', 'timelineOut'] as const
export type FitMethod = (typeof fitMethods)[number]
export type FitSource = { end: number; method: FitMethod; preservePitch?: boolean }
export const fitNames: Record<FitMethod, string> = {
  sourceIn: '원본 IN 고정',
  sourceOut: '원본 OUT 고정',
  speed: '속도로 길이 맞추기',
  timelineIn: '타임라인 IN 고정',
  timelineOut: '타임라인 OUT 고정',
}
export type Placement = { start: number; offset: number; len: number; clock?: Clock }
// IN is inclusive and OUT is exclusive for both ranges. Keep integer source
// boundaries and the exact duration in the clock, including after a split.
export function fitSource(asset: Asset, source: Range, start: number, fit: FitSource): Placement {
  const { end, method, preservePitch } = fit
  const { a, b } = source
  const input = b - a,
    target = end - start
  if (
    !fitMethods.includes(method) ||
    ![a, b, start, end].every(Number.isSafeInteger) ||
    start < 0 ||
    target < 1 ||
    input < 1 ||
    a < 0 ||
    b > asset.frames
  )
    throw Error('원본과 타임라인의 IN·OUT을 확인하세요.')
  if (preservePitch && (method !== 'speed' || (!asset.hasSound && asset.kind !== 'audio')))
    throw Error('소리가 있는 원본에서 속도로 맞출 때 음높이를 유지할 수 있습니다.')
  if (asset.kind === 'image') {
    if (method !== 'sourceIn') throw Error('사진은 원본 IN을 기준으로 길이를 맞추세요.')
    return { start, offset: 0, len: target }
  }
  if (method === 'timelineIn' || method === 'timelineOut') {
    const at = method === 'timelineOut' ? end - input : start
    if (at < 0) throw Error('타임라인 OUT 앞의 시간이 ' + -at + '프레임 부족합니다.')
    return { start: at, offset: a, len: input }
  }
  if (method === 'speed' && input !== target) {
    const rate = (input * 100) / target
    if (rate < 25 || rate > 400)
      throw Error('필요한 속도는 ' + Number(rate.toFixed(3)) + '%입니다. 25~400%로 구간을 조절하세요.')
    const clock: Clock = { lo: a, hi: b, from: rate, to: rate, duration: target, reverse: false }
    if (preservePitch) clock.preservePitch = true
    return { start, offset: 0, len: target, clock }
  }
  const offset = method === 'sourceOut' ? b - target : a
  if (offset < 0) throw Error('원본 OUT 앞의 길이가 ' + -offset + '프레임 부족합니다.')
  if (offset + target > asset.frames)
    throw Error('원본 IN 뒤의 길이가 ' + (offset + target - asset.frames) + '프레임 부족합니다.')
  return { start, offset, len: target }
}
