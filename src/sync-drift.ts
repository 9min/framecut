import { calibrate, cameraFrame, type Angle } from './camera-time.ts'
import type { Range } from './model.ts'
import { FPS } from './primitives.ts'
import type { Alignment } from './sync-audio.ts'

type Measurement = Pick<Alignment, 'delta' | 'score' | 'overlap' | 'separation'> & { frame: number }
export type CameraAlignment = Alignment & {
  calibration?: { angle: Angle; start: number; end: number; points: Measurement[] }
}

// Independent samples from the beginning, middle and end. Long takes do
// not require keeping an entire recording in memory.
export function syncRegions(bounds: Range) {
  const span = bounds.b - bounds.a
  if (span < 6 * FPS) throw Error('앞·중간·뒤의 소리를 따로 비교하려면 6초 이상이 필요합니다.')
  const size = Math.min(10 * FPS, Math.max(2 * FPS, Math.floor(span / 6)))
  return [bounds.a, bounds.a + Math.floor((span - size) / 2), bounds.b - size].map((a) => ({
    a,
    b: a + size,
  }))
}

export function fitCamera(angle: Angle, bounds: Range, points: Measurement[]): CameraAlignment {
  const [x, m, y] = points
  if (
    points.length !== 3 ||
    x.frame >= m.frame ||
    m.frame >= y.frame ||
    x.frame < bounds.a ||
    y.frame >= bounds.b ||
    points.some(
      (v) =>
        !Number.isInteger(v.frame) ||
        !Number.isInteger(v.delta) ||
        !(v.score >= 0.6 && v.score <= 1 + 1e-9) ||
        !(v.separation >= 0.08) ||
        !(v.overlap >= 2 * FPS),
    )
  )
    throw Error('세 구간의 공통 소리가 부족해 싱크 변화를 확인할 수 없습니다.')
  const fit = calibrate(angle, x.frame, y.frame, x.delta, y.delta)
  const shift = (n: number) => cameraFrame(fit, n) - n
  if (Math.abs(shift(m.frame) - m.delta) > 1)
    throw Error(
      '중간 지점이 앞뒤 싱크와 일치하지 않습니다. 녹화 중단이나 누락 구간을 확인하고 나눠서 보정하세요.',
    )
  const start = shift(bounds.a),
    end = shift(bounds.b - 1)
  return {
    delta: start,
    score: Math.min(...points.map((x) => x.score)),
    separation: Math.min(...points.map((x) => x.separation)),
    overlap: points.reduce((n, x) => n + x.overlap, 0),
    calibration: { angle: fit, start, end, points },
  }
}
