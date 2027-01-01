import type { Clip, Project } from './model.ts'

export type Peak = { id: string; db: number | null; gain: number }
export type PeakResult = Peak & { next: number; clipped: boolean }
export function possible(p: Project, c: Clip) {
  return (
    !c.disabled &&
    !c.muted &&
    !p.locks[c.lane] &&
    c.clock?.from !== 0 &&
    p.assets.some((a) => a.id === c.asset && a.hasSound)
  )
}
export function peakClips(p: Project, selection: string[]) {
  const ids = new Set(selection)
  return p.clips.filter((c) => ids.has(c.id) && possible(p, c)).sort((a, b) => a.start - b.start)
}
export function samplePeak(previous: number, data: Float32Array) {
  let max = previous
  for (let i = 0; i < data.length; i++) max = Math.max(max, Math.abs(data[i]))
  if (!Number.isFinite(max)) throw Error('오디오 샘플이 손상되었습니다.')
  return max
}
export function reading(c: Clip, peak: number): Peak {
  return { id: c.id, gain: c.gain, db: peak > 0 ? 20 * Math.log10(peak) + c.gain : null }
}
export function peakPlan(rows: Peak[], target: number, together = false): PeakResult[] {
  if (!Number.isFinite(target) || target > 0 || target < -24)
    throw Error('목표 피크는 −24~0 dBFS 범위로 입력하세요.')
  const highest = rows.reduce((m, x) => (x.db === null ? m : Math.max(m, x.db)), -Infinity)
  let delta = target - highest
  if (together && Number.isFinite(delta)) {
    for (const row of rows)
      if (row.db !== null) delta = Math.max(-60 - row.gain, Math.min(12 - row.gain, delta))
  }
  return rows.map((row) => {
    if (row.db === null) return { ...row, next: row.gain, clipped: false }
    const wanted = target - (together ? highest : row.db)
    const next = Math.min(
      12,
      Math.max(-60, Math.round((row.gain + (together ? delta : wanted)) * 1000) / 1000),
    )
    return { ...row, next, clipped: Math.abs(next - row.gain - wanted) > 0.00051 }
  })
}
export const db = (n: number) => Number(n.toFixed(1)).toFixed(1) + ' dBFS'
export function summary(row: PeakResult) {
  return row.db === null
    ? '무음 · 유지'
    : db(row.db) + ' → ' + db(row.db + row.next - row.gain) + (row.clipped ? ' · 게인 한도' : '')
}
