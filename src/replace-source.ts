import { moveGradient } from './gradient-keys.ts'
import { speedPartner } from './audio-edits.ts'
import { isAudio, isVideo } from './tracks.ts'
import type { Fade } from './fades.ts'
import type { Clip, Project } from './model.ts'
import { originalFrame } from './match.ts'
import { sourceTime, type Clock } from './retime.ts'

export type ReplaceSource = {
  type: 'replaceSource'
  id: string
  asset: string
  offset: number
  frame?: number
}
const tick = (n: number) => Math.floor(n + 1e-8)
const edge = (n: number) => (Math.abs(n - Math.round(n)) < 1e-8 ? Math.round(n) : n)

// Trim an old ramp only when the new file cannot supply its hidden handles.
// Endpoint speeds of a linear ramp preserve its integral on every subinterval.
function move(c: Clip, asset: string, frames: number, delta: number, still: boolean) {
  const r = c.clock
  let clock: Clock | undefined
  let offset = c.offset
  if (r) {
    if (r.lo + delta >= 0 && r.hi + delta <= frames) clock = { ...r, lo: r.lo + delta, hi: r.hi + delta }
    else {
      const a = sourceTime(c, c.offset),
        b = sourceTime(c, c.offset + c.len)
      const rate = (n: number) => r.from + ((r.to - r.from) * n) / r.duration
      const from = rate(c.offset),
        to = rate(c.offset + c.len)
      clock = {
        ...r,
        lo: edge(Math.min(a, b) + delta),
        hi: edge(Math.max(a, b) + delta),
        from,
        to,
        duration: c.len,
      }
      if (!Number.isInteger(from) || !Number.isInteger(to)) clock.manualRate = true
      offset = 0
    }
  } else if (!still) offset += delta
  const shift = offset - c.offset
  const fade = (r?: Fade) => (r ? { ...r, a: r.a + shift, b: r.b + shift } : undefined)
  // Keep the control points outside a cut: the curve entering the first visible
  // frame and the fade level at that frame depend on their original phase.
  if (!shift) return { ...c, asset, clock, offset }
  return {
    ...c,
    asset,
    clock,
    offset,
    ...(c.grade?.gradient?.keys ? { grade: moveGradient(c, shift) } : {}),
    motion: c.motion?.map((k) => ({ ...k, frame: k.frame + shift })),
    volume: c.volume?.map((k) => ({ ...k, frame: k.frame + shift })),
    fadeIn: fade(c.fadeIn),
    fadeOut: fade(c.fadeOut),
  }
}
export function replacement(p: Project, op: ReplaceSource) {
  const { asset, offset, frame } = op
  const c = p.clips.find((x) => x.id === op.id)
  const src = p.assets.find((x) => x.id === asset)
  const prev = p.assets.find((x) => x.id === c?.asset)
  if (
    !src ||
    !prev ||
    !c ||
    c.adjustment ||
    c.sequence ||
    c.rig ||
    c.visual ||
    (!isAudio(c.lane) && !isVideo(c.lane))
  )
    throw Error('일반 영상, 사진 또는 오디오 컷을 선택하세요.')
  const partner = speedPartner(p, c)
  if (c.group && !partner) throw Error('원본 교체 전에 그룹을 해제하세요.')
  const affected = partner ? [c, partner] : [c]
  for (const x of affected) {
    if (p.locks[x.lane]) throw Error(x.lane + ' 트랙이 잠겨 있습니다.')
    if (isAudio(x.lane)) {
      if (src.kind !== 'audio' && !src.hasSound) throw Error('소리가 있는 원본을 고르세요.')
    } else {
      if (src.kind === 'audio' || (src.kind === 'image') !== (prev.kind === 'image'))
        throw Error('영상은 영상으로, 사진은 사진으로 교체할 수 있습니다.')
      if (!src.hasSound && prev.hasSound && x.clock?.from !== 0 && (!x.muted || x.volume?.length))
        throw Error('새 영상에는 소리가 없습니다. 기존 오디오를 분리하거나 음소거하세요.')
    }
  }
  if (!Number.isSafeInteger(offset) || offset < 0 || offset >= src.frames)
    throw Error('새 원본 안에서 기준 프레임을 선택하세요.')
  if (frame !== undefined && (!Number.isSafeInteger(frame) || frame < c.start || frame >= c.start + c.len))
    throw Error('재생 헤드를 교체할 컷 안에 놓으세요.')
  const still = src.kind === 'image'
  if (still && (offset !== 0 || frame !== undefined)) throw Error('사진은 원본 시작점에서 교체하세요.')
  const first = sourceTime(c, c.offset),
    last = sourceTime(c, c.offset + c.len)
  const lo = edge(Math.min(first, last)),
    hi = edge(Math.max(first, last))
  const ref = frame === undefined ? tick(lo) : originalFrame(c, frame, prev)
  const delta = still ? 0 : offset - ref
  const start = still ? 0 : tick(lo + delta),
    end = still ? 1 : Math.max(start + 1, Math.ceil(edge(hi + delta)))
  if (start < 0) throw Error('새 원본 앞쪽에 ' + -start + '프레임이 부족합니다.')
  if (end > src.frames) throw Error('새 원본 뒤쪽에 ' + (end - src.frames) + '프레임이 부족합니다.')
  const clips = affected.map((x) => move(x, asset, src.frames, delta, still))
  return { target: c, source: src, previous: prev, clips, start, end }
}
export function replaceSource(p: Project, op: ReplaceSource) {
  const { clips } = replacement(p, op)
  const byId = new Map(clips.map((c) => [c.id, c]))
  return p.clips.map((x) => byId.get(x.id) ?? x)
}
