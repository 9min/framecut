// Compare only identical machines and workloads. Missing trials, smoke tests
// and incompatible browsers must never produce a green comparison.
const environment = ['type', 'cpu', 'ram', 'platform', 'chrome', 'mode']
export function summarize(bench) {
  const runs = bench.results
  if (!Array.isArray(runs) || runs.length !== 3) throw Error('60초 재생 3회를 모두 측정하세요.')
  let submitted = 0,
    missed = 0,
    late = 0,
    starved = 0
  for (const r of runs) {
    if (
      ![r.drawn, r.missed, r.underruns, r.starved].every((x) => Number.isSafeInteger(x) && x >= 0) ||
      r.missed + r.drawn !== 1800 ||
      r.seek?.n !== 50 ||
      ![r.maxGap, r.seek.p95, r.seek.p99].every((x) => Number.isFinite(x) && x >= 0)
    )
      throw Error('각 회차는 1,800프레임과 50회 탐색이 필요합니다.')
    submitted += r.drawn
    missed += r.missed
    late += r.underruns
    starved += r.starved
  }
  const median = (fn) => runs.map(fn).sort((a, b) => a - b)[1]
  const heap = runs.every((r) => Number.isFinite(r.jsHeap) && r.jsHeap > 0)
    ? median((r) => r.jsHeap) / 2 ** 20
    : null
  const selected = runs.filter((r) => r.selection !== undefined)
  if (
    selected.length &&
    (selected.length !== runs.length ||
      !selected.every(
        (r) => r.selection?.count === 100 && Number.isFinite(r.selection.p95) && r.selection.p95 >= 0,
      ))
  )
    throw Error('세 회차 모두 100회 선택 결과가 필요합니다.')
  return {
    selection: selected.length ? median((r) => r.selection.p95) : null,
    seek95: median((r) => r.seek.p95),
    seek99: median((r) => r.seek.p99),
    heap,
    gap: Math.max(...runs.map((r) => r.maxGap)),
    missed: (100 * missed) / (submitted + missed),
    late,
    starved,
  }
}
export function compare(before, after) {
  const mismatches = environment.filter((k) => !before[k] || before[k] !== after[k])
  if (mismatches.length) return { comparable: false, mismatches, rows: [] }
  const previous = summarize(before),
    current = summarize(after)
  const rows = []
  for (const [key, label, unit] of [
    ['seek95', '탐색 p95 중앙값', 'ms'],
    ['seek99', '탐색 p99 중앙값', 'ms'],
    ...(previous.selection !== null || current.selection !== null
      ? [['selection', '재생 중 선택 p95 중앙값', 'ms']]
      : []),
    ['gap', '가장 긴 제출 간격', 'ms'],
    ['heap', '재생 직후 JS 힙 중앙값', 'MiB'],
    ['missed', '캔버스 제출 누락률', '%'],
    ['late', '오디오 예약 지연', '회'],
    ['starved', '영상 대기열 고갈', '회'],
  ]) {
    const a = previous[key],
      b = current[key]
    const available = a !== null && b !== null
    const absolute = unit === '%' || unit === '회'
    const change = !available || (!absolute && a === 0) ? null : absolute ? b - a : (100 * (b - a)) / a
    const increased =
      available &&
      (unit === '%' ? change >= 0.2 - 1e-9 : unit === '회' ? b > a : a === 0 ? b > 0 : change >= 10 - 1e-9)
    const overBudget =
      (key === 'selection' && b !== null && after.results.some((r) => r.selection.p95 >= 80)) ||
      (key === 'gap' && b >= 100) ||
      (key === 'late' && b > 0) ||
      (key === 'missed' && after.results.some((r) => r.missed / 1800 > 0.005)) ||
      (key === 'seek95' && after.results.some((r) => r.seek.p95 > 120))
    rows.push({
      key,
      label,
      unit,
      before: a,
      after: b,
      change,
      changeUnit: unit === '%' ? '%p' : unit === '회' ? '회' : '%',
      review: increased || overBudget,
      overBudget,
    })
  }
  return { comparable: true, rows, review: rows.filter((x) => x.review).map((x) => x.key) }
}
