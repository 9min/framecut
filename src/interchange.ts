import { blank, clip, stop, tc, validate, type Clip, type Project, type Lane, type Asset } from './model.ts'

import { isVideo, isText, isAudio, videos, audios, layout, type Layout, type Channel } from './tracks.ts'

type Format = 'otio' | 'edl'
const time = (value: number) => ({ OTIO_SCHEMA: 'RationalTime.1', value, rate: 30 })
const range = (start: number, len: number) => ({
  OTIO_SCHEMA: 'TimeRange.1',
  start_time: time(start),
  duration: time(len),
})
const item = (schema: string, name: string, start?: number, len = 0) => ({
  OTIO_SCHEMA: schema,
  metadata: {},
  name,
  effects: [],
  markers: [],
  enabled: true,
  color: null,
  source_range: start === undefined ? null : range(start, len),
})
const clean = (s: string) => s.replace(/[\r\n\t]/g, ' ').trim()
const invalid = (what: string): never => {
  throw Error(what + ' 형식은 지원하지 않습니다. 30fps 단순 컷을 사용하세요.')
}
function original(p: Project, c: Clip, audio = false) {
  const a = p.assets.find((x) => x.id === (audio ? c.asset : c.visual?.id || c.asset))
  if (!a) throw Error('원본 연결을 확인하세요.')
  if (!audio && c.visual?.drift)
    throw Error('두 지점 싱크 보정은 컷 목록에 담을 수 없습니다. MP4로 출력하거나 보정을 해제하세요.')
  if (c.clock && (audio || !c.visual))
    throw Error('속도 변경이나 정지 화면은 원래 속도로 복귀하거나 MP4로 출력한 뒤 가져오세요.')
  return { a, offset: c.offset + (audio ? 0 : (c.visual?.delta ?? 0)) }
}
export function interchange(p: Project, format: Format) {
  const rows = p.clips
    .filter((c) => !c.disabled && !c.adjustment && !p.muted[c.lane] && !isText(c.lane))
    .sort((a, b) => a.start - b.start)
  if (rows.some((c) => c.sequence && (format === 'otio' || c.lane === 'V1')))
    throw Error('중첩 안의 컷 목록을 전달하려면 해당 시퀀스를 열어 저장하세요.')
  const v1 = rows.filter((c) => c.lane === 'V1')
  if (!rows.length || (format === 'edl' && !v1.length))
    throw Error('내보낼 컷을 확인하세요. EDL은 V1만 내보냅니다.')
  if (format === 'edl') {
    if (v1.length > 999) throw Error('EDL은 한 번에 999컷까지 지원합니다.')
    const lines = ['TITLE: ' + clean(p.title), 'FCM: NON-DROP FRAME', '']
    const reels = new Map<string, string>()
    for (const [i, c] of v1.entries()) {
      const { a, offset } = original(p, c)
      if (stop(c) >= 30 * 86400 || offset + c.len >= 30 * 86400 || a.kind !== 'video')
        throw Error('EDL은 하루 미만의 동영상 컷만 지원합니다.')
      if (!reels.has(a.id)) reels.set(a.id, 'R' + String(reels.size + 1).padStart(7, '0'))
      const n = String(i + 1).padStart(3, '0')
      lines.push(
        n +
          '  ' +
          reels.get(a.id) +
          ' V     C        ' +
          [offset, offset + c.len, c.start, stop(c)].map(tc).join(' '),
        '* FROM CLIP NAME: ' + clean(a.name),
        '* FROM CLIP: ' + clean(a.name),
        '',
      )
    }
    return lines.join('\r\n')
  }
  function track(lane: Lane, audio: boolean) {
    const children: unknown[] = []
    let head = 0
    for (const c of rows) {
      if (c.lane !== lane) continue
      if (audio && (c.muted || !p.assets.find((a) => a.id === c.asset)?.hasSound)) continue
      const { a, offset } = original(p, c, audio)
      if (c.start > head) children.push(item('Gap.1', '', 0, c.start - head))
      const available = a.kind === 'image' ? Math.max(a.frames, c.len + offset) : a.frames
      children.push({
        ...item('Clip.2', a.name, offset, c.len),
        metadata: { Framecut: { muted: c.muted } },
        media_references: {
          DEFAULT_MEDIA: {
            OTIO_SCHEMA: 'ExternalReference.1',
            metadata: {},
            name: '',
            available_range: range(0, available),
            available_image_bounds: null,
            target_url: encodeURIComponent(a.name),
          },
        },
        active_media_reference_key: 'DEFAULT_MEDIA',
      })
      head = stop(c)
    }
    if (!children.length) return
    const embedded = audio && isVideo(lane)
    return {
      ...item('Track.1', embedded ? lane + ' sound' : lane),
      kind: audio ? 'Audio' : 'Video',
      metadata: embedded ? { Framecut: { embedded: lane } } : {},
      children,
    }
  }
  const tracks = layout(p)
  const video = tracks.order.filter(isVideo).reverse()
  const children = [
    ...video.map((l) => track(l, false)),
    ...video.map((l) => track(l, true)),
    ...tracks.order.filter(isAudio).map((l) => track(l, true)),
  ].filter(Boolean)
  const markers = p.markers.map((f, i) => ({
    OTIO_SCHEMA: 'Marker.2',
    name: 'M' + (i + 1),
    metadata: {},
    comment: '',
    color: 'GREEN',
    marked_range: range(f, 0),
  }))
  return JSON.stringify(
    {
      OTIO_SCHEMA: 'Timeline.1',
      name: p.title,
      metadata: { Framecut: { ratio: p.ratio, tracks } },
      global_start_time: time(0),
      tracks: { ...item('Stack.1', 'tracks'), markers, children },
    },
    null,
    2,
  )
}
function readTc(s: string) {
  const [h, m, t, f] = s.split(':').map(Number)
  if (h >= 24 || m >= 60 || t >= 60 || f >= 30) return invalid('EDL 시간')
  return ((h * 60 + m) * 60 + t) * 30 + f
}
function local(assets: Asset[], name: string) {
  const hits = assets.filter((x) => x.name === name)
  if (hits.length !== 1)
    throw Error(
      (hits.length ? '동일한 이름의 미디어가 여러 개입니다 · ' : '먼저 미디어에 추가하세요 · ') + name,
    )
  return hits[0]
}
function fromEdl(text: string, p: Project) {
  if (/FCM:\s*DROP FRAME/i.test(text)) return invalid('드롭 프레임')
  const rows = text.split(/\r?\n(?=[ \t]*\d+\s)/)
  const title = rows.shift()?.match(/TITLE:\s*([^\r\n]+)/)?.[1]
  if (title) p.title = clean(title).slice(0, 120)
  for (const row of rows) {
    const match = row.trim().match(/^\d+\s+(\S+)\s+V\s+C\s+((?:\d\d:\d\d:\d\d:\d\d\s*){4})/)
    if (!match || /^M2\s/m.test(row)) return invalid('EDL 이벤트')
    const name = row.match(/^\*\s*FROM CLIP(?: NAME)?:\s*([^\r\n]+)/im)?.[1].trim() || match[1]
    const [a, b, start, end] = match[2].trim().split(/\s+/).map(readTc)
    if (b - a !== end - start) return invalid('EDL 속도')
    if (match[1] === 'BL') continue
    p.clips.push({ ...clip(local(p.assets, name), start, 'V1'), offset: a, len: end - start })
  }
}
type OTTime = { rate: number; value: number }
type OTNode = {
  OTIO_SCHEMA: string
  kind?: string
  enabled?: boolean
  effects?: unknown[]
  name: string
  children?: OTNode[]
  source_range?: { duration: OTTime; start_time: OTTime }
  markers?: { marked_range: { start_time: OTTime } }[]
  active_media_reference_key?: string
  media_references?: Record<string, { target_url?: string }>
  media_reference?: { target_url?: string }
  metadata?: { Framecut?: { muted?: boolean; embedded?: string; ratio?: Project['ratio']; tracks?: Layout } }
}
function frame(t?: OTTime) {
  if (!t || t.rate !== 30 || !Number.isSafeInteger(t.value) || t.value < 0 || t.value > 30 * 86400)
    return invalid('OTIO 시간')
  return t.value
}
function fromOtio(text: string, p: Project) {
  const root = JSON.parse(text) as OTNode & { tracks: OTNode }
  if (root?.OTIO_SCHEMA !== 'Timeline.1' || !Array.isArray(root.tracks?.children) || root.tracks.source_range)
    return invalid('OTIO 시퀀스')
  p.title = clean(root.name || 'OTIO').slice(0, 120)
  const ratio = root.metadata?.Framecut?.ratio
  if (ratio && ['16:9', '9:16', '1:1'].includes(ratio)) p.ratio = ratio
  const markers = new Set<number>()
  for (const m of root.tracks.markers || []) markers.add(frame(m.marked_range.start_time))
  const used = new Set<Channel>()
  const pairs: { lane: Lane; audio: Clip[] }[] = []
  for (const t of root.tracks.children) {
    if (t.enabled === false) continue
    if (t.OTIO_SCHEMA !== 'Track.1' || !Array.isArray(t.children) || t.source_range || t.effects?.length)
      return invalid('OTIO 중첩 트랙')
    const embedded = t.metadata?.Framecut?.embedded
    const audioTrack = t.kind === 'Audio'
    const lane = audioTrack
      ? embedded
        ? 'A1'
        : isAudio(t.name)
          ? t.name
          : audios.find((l) => !used.has(l))
      : isVideo(t.name)
        ? t.name
        : videos.find((l) => !used.has(l))
    if (!lane || !['Audio', 'Video'].includes(t.kind || '') || (!embedded && used.has(lane)))
      return invalid('추가 트랙')
    if (!embedded) used.add(lane)
    const audio: Clip[] = []
    let start = 0
    for (const x of t.children) {
      const len = frame(x.source_range?.duration)
      if (x.OTIO_SCHEMA !== 'Gap.1' && x.enabled !== false) {
        if (!['Clip.1', 'Clip.2'].includes(x.OTIO_SCHEMA) || x.effects?.length)
          return invalid('OTIO 효과 또는 전환')
        const url =
          x.media_references?.[x.active_media_reference_key || 'DEFAULT_MEDIA']?.target_url ||
          x.media_reference?.target_url
        const name = url ? decodeURIComponent(url.split(/[\\/]/).at(-1)!) : x.name
        const asset = local(p.assets, name)
        const c = {
          ...clip(asset, start, lane),
          offset: frame(x.source_range?.start_time),
          len,
          muted: x.metadata?.Framecut?.muted === true,
        }
        if (embedded) audio.push(c)
        else p.clips.push(c)
      }
      start += len
    }
    if (embedded) {
      if (!isVideo(embedded) || !audioTrack) return invalid('연결 오디오')
      pairs.push({ lane: embedded, audio })
    }
    for (const m of t.markers || []) markers.add(frame(m.marked_range.start_time))
  }
  for (const { lane, audio } of pairs) {
    const map = new Map(audio.map((c) => [c.start, c]))
    for (const c of p.clips.filter((x) => x.lane === lane)) {
      const a = map.get(c.start)
      if (!a) {
        c.muted = true
        continue
      }
      if (a.len !== c.len) return invalid('편집된 연결 오디오')
      if (a.asset !== c.asset || a.offset !== c.offset) {
        c.visual = { id: c.asset, delta: c.offset - a.offset }
        c.asset = a.asset
        c.offset = a.offset
      }
      map.delete(c.start)
    }
    if (map.size) return invalid('잘린 연결 오디오')
  }
  const video = [...used].filter(isVideo).reverse(),
    audio = [...used].filter(isAudio)
  if (!used.has('V1')) video.push('V1')
  if (!used.has('A1')) audio.unshift('A1')
  p.tracks = root.metadata?.Framecut?.tracks ?? { order: [...video, ...audio], names: {} }
  p.markers = [...markers].sort((a, b) => a - b)
}
export function importCuts(text: string, format: Format, source: Project) {
  const p = blank()
  p.assets = source.assets
  p.ratio = source.ratio
  if (format === 'edl') fromEdl('\n' + text.replace(/^\uFEFF/, ''), p)
  else fromOtio(text, p)
  if (!p.clips.length || p.clips.length > 10000) throw Error('1~10,000개 컷을 가져올 수 있습니다.')
  p.title += ' · ' + format.toUpperCase()
  return validate(p)
}
