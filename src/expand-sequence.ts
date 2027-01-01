import { soundingClip } from './camera-mic.ts'
import { hasTone } from './tone.ts'
import { duration, stop, tc, type Clip, type Project } from './model.ts'
import type { Fade } from './fades.ts'
import { clones } from './selection.ts'
import { isAudio, isText, layout, rows, changeTracks, type Lane } from './tracks.ts'
import { activeBus, channelGains } from './mixer.ts'
import { maxKeys, volumeDb } from './volume.ts'
import { childProject } from './sequences.ts'

function transferFade(
  outer: Fade | undefined,
  inner: Fade | undefined,
  parentOffset: number,
  len: number,
  offset: number,
  side: 'in' | 'out',
) {
  if (!outer || (side === 'in' ? outer.b <= parentOffset : outer.a >= parentOffset + len)) return inner
  const shift = offset - parentOffset
  if (inner || outer.a + shift < 0)
    throw Error('겹치는 페이드 또는 잘린 페이드가 있습니다. 배치의 페이드를 조정하세요.')
  return { ...outer, a: outer.a + shift, b: outer.b + shift }
}

// The timeline master is already in the parent gains. Compare both channels
// before folding a second mixer strip into a scalar clip gain.
function audioSettings(p: Project, child: Project, entry: Clip, c: Clip, parentOffset: number) {
  const muted = c.muted || entry.muted
  const audible = activeBus(p, entry) && activeBus(child, c)
  const direct = activeBus(p, c)
  const issue = () => new Error(c.lane + ' 믹서의 밸런스·음소거·솔로 또는 게인 범위를 확인하세요.')
  if (!muted && audible !== direct) throw issue()
  const parent = channelGains(p, entry),
    inner = channelGains(child, c),
    target = channelGains(p, c)
  const wanted = [parent[0] * inner[0], parent[1] * inner[1]]
  const side = target[0] >= target[1] ? 0 : 1
  const ratio = target[side] ? wanted[side] / target[side] : 1
  if (!Number.isFinite(ratio) || ratio <= 0 || wanted.some((x, i) => Math.abs(x - target[i] * ratio) > 1e-8))
    throw issue()
  const gain = Math.abs(ratio - 1) < 1e-10 ? c.gain : +(c.gain + 20 * Math.log10(ratio)).toFixed(10)
  if (gain > 12 || gain < -60) throw issue()
  let volume = c.volume
  if (entry.volume) {
    // A sum of piecewise linear dB curves is linear between their combined knots.
    const times = new Set([0, c.len])
    for (const key of c.volume ?? [])
      if (key.frame > c.offset && key.frame < c.offset + c.len) times.add(key.frame - c.offset)
    for (const key of entry.volume)
      if (key.frame > parentOffset && key.frame < parentOffset + c.len) times.add(key.frame - parentOffset)
    volume = [...times]
      .sort((a, b) => a - b)
      .map((t) => ({
        frame: c.offset + t,
        db: volumeDb(c.volume, c.offset + t) + volumeDb(entry.volume, parentOffset + t),
      }))
    if (volume.length > maxKeys || volume.some((k) => k.db < -60 || k.db > 12))
      throw Error(c.lane + ' 음량 키 합계가 허용 범위를 벗어납니다.')
  }
  return {
    muted,
    gain,
    volume,
    fadeIn: transferFade(entry.fadeIn, c.fadeIn, parentOffset, c.len, c.offset, 'in'),
    fadeOut: transferFade(entry.fadeOut, c.fadeOut, parentOffset, c.len, c.offset, 'out'),
  }
}

function overlaps(list: Clip[], clip: Clip) {
  let lo = 0,
    hi = list.length
  while (lo < hi) {
    const i = (lo + hi) >>> 1
    if (stop(list[i]) <= clip.start) lo = i + 1
    else hi = i
  }
  return lo < list.length && list[lo].start < stop(clip)
}

// One level only. Keep the source definition, other placements, outer clips and markers intact.
export function expansion(p: Project, clipId: string) {
  const entry = p.clips.find((x) => x.id === clipId)
  const source = p.sequences?.find((s) => s.id === entry?.sequence)
  if (!entry || !source) throw Error('펼칠 중첩 시퀀스 클립을 선택하세요.')
  if (p.locks[entry.lane]) throw Error(entry.lane + ' 트랙 잠금을 해제하세요.')
  if (entry.group) throw Error('배치의 그룹을 먼저 해제하세요.')
  if (entry.exit || p.clips.some((x) => x.exit?.target === entry.id))
    throw Error('시퀀스 양 끝에 적용한 영상 전환을 해제한 뒤 펼치세요.')
  if (entry.disabled || p.muted[entry.lane]) throw Error('시퀀스 배치와 트랙을 먼저 켜세요.')
  if (
    entry.motion?.length ||
    hasTone(entry) ||
    (entry.blend && entry.blend !== 'normal') ||
    entry.grade ||
    entry.opacity !== 100 ||
    entry.scale !== 100 ||
    entry.x ||
    entry.y ||
    entry.angle ||
    entry.brightness !== 100 ||
    entry.contrast !== 100 ||
    entry.saturation !== 100
  )
    throw Error(
      '배치 전체에 적용한 변형·모션·색보정·불투명도와 혼합 모드는 내부에서 편집하거나 초기화한 뒤 펼치세요.',
    )
  const child = childProject(p, source)
  const start = entry.offset,
    end = start + entry.len
  const visible = source.clips.filter((x) => x.start < end && stop(x) > start)
  if (!visible.length) throw Error('이 구간에 펼칠 클립이 없습니다.')
  const used = new Set(visible.map((x) => x.lane))
  const lanes = rows(layout(child)).filter((lane) => used.has(lane))
  let next = p
  const added: Lane[] = []
  for (const lane of lanes.toReversed()) {
    if (p.locks[lane] || child.locks[lane]) throw Error(lane + ' 트랙 잠금을 해제하세요.')
    if (!!p.muted[lane] !== !!source.muted[lane])
      throw Error(lane + ' 트랙의 표시 상태를 안팎에서 일치시키세요.')
    if (!rows(layout(next)).includes(lane)) {
      next = changeTracks(next, { type: 'track', lane, action: 'add' })
      added.push(lane)
    }
  }
  const order = rows(layout(next))
  const visual = lanes.filter((l) => !isAudio(l))
  if (visual.some((l, i) => i > 0 && order.indexOf(visual[i - 1]) >= order.indexOf(l)))
    throw Error('내부와 상위 시퀀스의 영상·자막 트랙 순서를 일치시키세요.')
  const outside = new Map<Lane, Clip[]>()
  for (const clip of p.clips) {
    if (clip === entry || clip.start >= stop(entry) || stop(clip) <= entry.start) continue
    const list = outside.get(clip.lane)
    if (list) list.push(clip)
    else outside.set(clip.lane, [clip])
  }
  for (const list of outside.values()) list.sort((a, b) => a.start - b.start)
  const sourceIds = new Set(visible.map((c) => c.id))
  const audible = new Set(p.assets.filter((a) => a.hasSound).map((a) => a.id))
  // A partial transition would need samples from outside the placement.
  for (const x of source.clips) {
    if (!x.exit) continue
    const cut = stop(x),
      a = cut - Math.floor(x.exit.frames / 2),
      b = a + x.exit.frames
    if (
      a < end &&
      b > start &&
      (start > a || end < b || !sourceIds.has(x.exit.target) || !sourceIds.has(x.id))
    )
      throw Error(x.lane + ' 영상 전환 중간을 자른 배치입니다. 양쪽 컷을 포함하세요.')
  }
  const parts = visible.map((x) => {
    const a = Math.max(x.start, start),
      b = Math.min(stop(x), end)
    const c = { ...x, start: entry.start + a - start, len: b - a, offset: x.offset + a - x.start }
    if (overlaps(outside.get(c.lane) ?? [], c))
      throw Error(c.lane + ' ' + tc(c.start) + '에 다른 클립이 있습니다. 해당 구간을 비우세요.')
    if (!isAudio(c.lane)) {
      for (const [lane, list] of outside) {
        if (isAudio(lane) || lane === c.lane || !overlaps(list, c)) continue
        const above = order.indexOf(lane) < order.indexOf(c.lane)
        if (above !== order.indexOf(lane) < order.indexOf(entry.lane))
          throw Error(lane + ' 트랙과의 합성 순서가 바뀝니다. 겹치는 구간을 확인하세요.')
        if (c.adjustment && !above)
          throw Error('조정 레이어가 바깥 ' + lane + ' 트랙에도 적용됩니다. 겹치는 구간을 확인하세요.')
      }
    }
    if (c.exit && !sourceIds.has(c.exit.target)) c.exit = undefined
    if (
      !isText(c.lane) &&
      (c.sequence || audible.has(c.followAudio || c.pinnedMic ? soundingClip(p, c).asset : c.asset))
    )
      Object.assign(c, audioSettings(next, child, entry, c, a))
    return c
  })
  if (
    !parts.some((c) => stop(c) === stop(entry)) &&
    duration({ ...p, clips: p.clips.filter((c) => c !== entry) }) < stop(entry)
  )
    throw Error('마지막 빈 구간을 먼저 트림해야 전체 길이를 유지할 수 있습니다.')
  return { entry, source, parts, lanes, added, next }
}

export function expandSequence(p: Project, clipId: string) {
  const { entry, parts, next } = expansion(p, clipId)
  const first = parts.reduce((n, c) => Math.min(n, c.start), Infinity)
  const copies = clones(parts, first)
  return { ...next, clips: next.clips.flatMap((c) => (c === entry ? copies : [c])) }
}
