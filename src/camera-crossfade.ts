import { clip, stop, tc, type Project } from './model.ts'
import { followPlan } from './camera-audio.ts'
import { matchingPair } from './audio-edits.ts'
import { projectMic } from './camera-mic.ts'
import { crossfadeCurves, type CrossfadeCurve } from './crossfade.ts'
import { setFade } from './fades.ts'
import { activeBus } from './mixer.ts'
import { isAudio } from './tracks.ts'

export type CameraCrossfade = { type: 'cameraCrossfade'; id: string; frames: number; curve?: CrossfadeCurve }
type Segment = { index: number; start: number; end: number }

export function cameraCrossfade(p: Project, op: CameraCrossfade) {
  const c = p.clips.find((x) => x.id === op.id)
  if (!c?.rig) throw Error('멀티캠을 적용한 컷을 선택하세요.')
  const { run, issue, silent, first, end, options, fallback } = followPlan(p, c)
  if (issue) throw Error(issue)
  if (c.group) throw Error('클립 묶음을 먼저 해제하세요.')
  if (silent) throw Error('화면에 맞춰 마이크를 바꾸면 소리가 없는 컷이 있습니다.')
  const curve = op.curve ?? 'power'
  if (!crossfadeCurves.includes(curve) || !Number.isInteger(op.frames) || op.frames < 1 || op.frames > 30)
    throw Error('교차 페이드 곡선과 길이 1~30프레임을 확인하세요.')
  if (!activeBus(p, c)) throw Error('멀티캠 트랙의 믹서 음소거와 솔로를 확인하세요.')
  // Resolve the same per-shot fallback as live camera switching, and join
  // adjoining shots that play the same microphone before looking for handles.
  const parts: Segment[] = []
  for (const shot of run) {
    const mic = shot.visual && options.find((x) => x.asset.id === shot.visual!.id)
    const index =
      mic?.span && mic.span.start <= shot.start && mic.span.start + mic.span.len >= stop(shot)
        ? mic.number - 1
        : 0
    const prev = parts.at(-1)
    if (prev?.index === index) prev.end = stop(shot)
    else parts.push({ index, start: shot.start, end: stop(shot) })
  }
  if (parts.length < 2) throw Error('녹음이 바뀌는 전환점이 없습니다.')
  const sources = new Set(parts.map((x) => options[x.index].asset.id))
  if (
    p.clips.some(
      (x) =>
        isAudio(x.lane) &&
        sources.has(x.asset) &&
        !x.disabled &&
        !x.muted &&
        !p.muted[x.lane] &&
        activeBus(p, x) &&
        x.start < end &&
        stop(x) > first.start,
    )
  )
    throw Error('이 구간에서 이미 재생하는 카메라 녹음이 있습니다. 해당 음원을 먼저 확인하세요.')
  const { left, right, project } = matchingPair(p, { ...first, len: end - first.start })
  const spans = parts.map((s) => ({ ...s }))
  const lengths: number[] = []
  // Reserve a frame in each shot. Where one handle ends, take the remainder
  // on the other side. Never spill a fade into the next on the same lane.
  for (let i = 1; i < parts.length; i++) {
    const a = parts[i - 1],
      b = parts[i]
    const out = options[a.index].span!,
      incoming = options[b.index].span!
    const cut = b.start
    const early = Math.min(
      cut - incoming.start,
      i === 1 ? cut - a.start - 1 : Math.floor((cut - a.start) / 2),
    )
    const late = Math.min(
      out.start + out.len - cut,
      i === parts.length - 1 ? b.end - cut - 1 : Math.floor((b.end - cut - 1) / 2),
    )
    const n = Math.min(op.frames, early + late)
    if (n < 1) throw Error(tc(cut) + '에 겹칠 녹음이 없습니다. 컷 길이와 싱크를 확인하세요.')
    const pre = Math.max(n - late, Math.min(early, Math.floor(n / 2)))
    spans[i].start = cut - pre
    spans[i - 1].end = cut + n - pre
    lengths.push(n)
  }
  if (
    (first.fadeIn && first.start + first.fadeIn.b - first.offset > spans[1].start) ||
    (first.fadeOut && first.start + first.fadeOut.a - first.offset < spans.at(-2)!.end)
  )
    throw Error('기존 페이드가 교차 구간과 겹칩니다. 페이드 길이를 먼저 줄이세요.')
  const sounds = spans.map(({ start, end, index }, i) => {
    const { asset } = options[index]
    const mic = projectMic(
      {
        ...first,
        start,
        len: end - start,
        offset: first.offset + start - first.start,
        visual: index ? c.rig![index] : undefined,
        followAudio: true,
        pinnedMic: undefined,
      },
      asset,
    )
    if (mic.asset !== asset.id) throw Error('마이크의 녹음 범위와 싱크를 확인하세요.')
    const { gain, volume, fadeIn, fadeOut, eq, audioChannels, color, len, clock, offset } = mic
    const result = {
      ...clip(asset, start, i % 2 ? right : left),
      len,
      offset,
      clock,
      gain,
      volume,
      fadeIn,
      fadeOut,
      eq,
      audioChannels,
      color,
    }
    for (const [side, frames] of [
      ['in', lengths[i - 1]],
      ['out', lengths[i]],
    ] as const)
      if (frames)
        Object.assign(result, setFade(result, { type: 'fade', id: result.id, frames, curve, side }, true))
    return result
  })
  const selected = new Set(run)
  const clips = project.clips.map((x) =>
    selected.has(x) ? { ...x, muted: true, followAudio: undefined, pinnedMic: undefined } : x,
  )
  clips.push(...sounds)
  const shortest = Math.min(...lengths),
    longest = Math.max(...lengths)
  return {
    project: { ...project, clips },
    left,
    right,
    curve,
    fallback,
    sounds,
    lengths,
    shortest,
    longest,
    shortened: lengths.filter((n) => n < op.frames).length,
  }
}
