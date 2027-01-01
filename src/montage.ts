import { clip, duration, edit, stop, tc, type Project, type Range, type Asset } from './model.ts'
import { isVideo, layout, type Lane } from './tracks.ts'
import { assetIndex } from './frame-index.ts'
import { tempoPoints, type Tempo } from './tempo.ts'
import { fitSource } from './fit-source.ts'

export type Shot = { asset: string; span?: Range }
export type Montage = {
  type: 'montage'
  lane: Lane
  sources: Shot[]
  range?: Range
  tempo?: Tempo
  method?: 'trim' | 'speed'
  repeat?: boolean
  sound?: boolean
}

function within(span: Range, end: number) {
  return (
    Number.isSafeInteger(span.a) &&
    Number.isSafeInteger(span.b) &&
    span.a >= 0 &&
    span.b > span.a &&
    span.b <= end
  )
}
export function montagePoints(p: Project, range?: Range, tempo?: Tempo) {
  const total = duration(p)
  if (range && !within(range, total)) throw Error('시퀀스 안에 IN과 OUT을 지정하세요.')
  if (tempo) return tempoPoints(range ?? { a: 0, b: total }, tempo)
  const points = new Set(
    p.markers.filter(
      (f) => Number.isSafeInteger(f) && f >= 0 && f <= total && (!range || (f > range.a && f < range.b)),
    ),
  )
  if (range) {
    points.add(range.a)
    points.add(range.b)
  }
  return [...points].sort((a, b) => a - b)
}
export function montage(p: Project, op: Montage) {
  const { lane, sources, range, repeat, sound = false, method = 'trim' } = op
  if (!isVideo(lane) || p.muted[lane] || p.locks[lane])
    throw Error('잠겨 있지 않고 켜진 영상 트랙을 선택하세요.')
  if (!sources.length || sources.length > 200) throw Error('영상과 사진을 1~200개 선택하세요.')
  if (method !== 'trim' && method !== 'speed') throw Error('클립 길이를 맞추는 방법을 확인하세요.')
  const points = montagePoints(p, range, op.tempo)
  const slots = points.length - 1
  if (slots < 1) throw Error('마커를 두 개 이상 찍거나 IN과 OUT을 지정하세요.')
  if (sources.length > slots)
    throw Error('구간이 ' + (sources.length - slots) + '개 부족합니다. 원본 수를 줄이거나 마커를 추가하세요.')
  const count = repeat ? slots : sources.length
  if (count > 200) throw Error('200컷 이내로 구간을 좁히거나 반복을 끄세요.')
  const first = points[0],
    last = points[count]
  const occupied = p.clips.find((c) => c.lane === lane && c.start < last && stop(c) > first)
  if (occupied)
    throw Error(
      lane + '의 ' + tc(Math.max(first, occupied.start)) + '에 기존 컷이 있습니다. 빈 트랙을 선택하세요.',
    )
  const assets = assetIndex(p.assets)
  const ordered = sources.map(({ asset, span }) => {
    const a = assets.get(asset)
    if (!a || a.kind === 'audio') throw Error('프로젝트의 영상이나 사진을 선택하세요.')
    if (span && !within(span, a.frames)) throw Error(a.name + '의 원본 IN·OUT을 확인하세요.')
    return { a, source: span ?? { a: 0, b: a.frames } }
  })
  const clips = Array.from({ length: count }, (_, i) => {
    const { a, source } = ordered[i % ordered.length]
    const start = points[i],
      end = points[i + 1]
    try {
      const retime = a.kind === 'video' && method === 'speed'
      const missing = end - start - (source.b - source.a)
      if (!retime && a.kind === 'video' && missing > 0)
        throw Error('원본 구간이 ' + missing + '프레임 부족합니다.')
      const position = fitSource(a, source, start, { end, method: retime ? 'speed' : 'sourceIn' })
      const c = { ...clip(a, start, lane), ...position }
      if (a.hasSound && !sound) c.muted = true
      return c
    } catch (e) {
      throw Error(i + 1 + '번째 컷 · ' + a.name + ' · ' + (e as Error).message)
    }
  })
  const add = !layout(p).order.includes(lane)
  const ready = add ? edit(p, { type: 'track', lane, action: 'add' }) : p
  const tempo = op.tempo
  const marked = tempo?.mark
    ? { ...ready, markers: [...new Set([...p.markers, ...clips.map((c) => c.start)])].sort((a, b) => a - b) }
    : ready
  const project = edit(marked, { type: 'import', assets: [], clips })
  const change =
    lane +
    (add ? ' 새 트랙' : '') +
    ' · ' +
    tc(first) +
    ' → ' +
    tc(last) +
    ' · ' +
    count +
    '컷 · ' +
    (method === 'speed' ? '구간에 맞춰 배속' : '원본 IN부터 자르기') +
    (tempo
      ? ' · ' + tempo.bpm + ' BPM · ' + tempo.beats + '박마다' + (tempo.mark ? ' · 마커 추가' : '')
      : '') +
    (sound ? ' · 원본 소리 포함' : ' · 원본 소리 끔') +
    '\n' +
    ordered
      .slice(0, 5)
      .map(({ a }) => a.name)
      .join(' → ') +
    (ordered.length > 5 ? ' …' : '') +
    (repeat ? ' · 순서 반복' : '')
  return { project, clips, change }
}
export function shotFor(a: Asset, marks: Map<string, Range>): Shot {
  return { asset: a.id, span: a.kind === 'video' ? marks.get(a.id) : undefined }
}
