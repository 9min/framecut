import { clip, stop, type Clip, type Project } from './model.ts'
import { cameraRun } from './multicam.ts'
import type { Angle } from './camera-time.ts'
import { activeBus } from './mixer.ts'
import { changeTracks, isAudio, layout, nextLane } from './tracks.ts'
import type { Clock } from './retime.ts'

export type CameraAudioEdit = { type: 'cameraAudio'; id: string; cameras: number[]; listen?: number }

// The picture picks whole frames. Audio uses one continuous mapping across
// the full run, so drift never drops or repeats an entire video frame of PCM.
export function micSpan(angle: Angle, first: Clip, end: number, frames: number) {
  const d = angle.drift
  const slope = d ? d.change / (d.b - d.a) : 0
  const rate = 1 + slope
  if (rate < 0.25 || rate > 4) return
  const source = first.offset + angle.delta + slope * (first.offset - (d?.a ?? 0))
  const a = Math.max(0, Math.ceil(-source / rate - 1e-8))
  const b = Math.min(end - first.start, Math.floor((frames - source) / rate + 1e-8))
  if (b <= a) return
  const start = first.start + a
  const len = b - a
  const lo = Math.max(0, source + a * rate)
  if (!d) return { start, len, offset: lo }
  const hi = Math.min(frames, source + b * rate)
  const clock: Clock = { lo, hi, duration: len, from: rate * 100, to: rate * 100, reverse: false }
  return { start, len, offset: 0, clock }
}

export function microphoneOptions(p: Project, c: Clip) {
  if (!c.rig) throw Error('멀티캠을 적용한 컷을 선택하세요.')
  const { first, end, run, angles } = cameraRun(p, c)
  const options = angles.map((angle, i) => {
    const asset = p.assets.find((a) => a.id === angle.id)!
    const span = asset.hasSound ? micSpan(angle, first, end, asset.frames) : undefined
    const complete = !!span && span.start === first.start && span.start + span.len === end
    return { number: i + 1, asset, span, complete }
  })
  return { first, end, run, options }
}

export function cameraAudio(p: Project, op: CameraAudioEdit) {
  const c = p.clips.find((x) => x.id === op.id)
  if (!c) throw Error('멀티캠 컷을 찾지 못했습니다.')
  const { first, end, run, options } = microphoneOptions(p, c)
  if (c.disabled || p.muted[c.lane] || p.locks[c.lane])
    throw Error('멀티캠 트랙의 잠금과 표시 상태를 확인하세요.')
  const { cameras, listen = 0 } = op
  if (
    !Array.isArray(cameras) ||
    !cameras.length ||
    cameras.length > 4 ||
    new Set(cameras).size !== cameras.length ||
    (listen !== 0 && !cameras.includes(listen))
  )
    throw Error('가져올 카메라와 주 음원을 확인하세요.')
  let q = { ...p, clips: [...p.clips] }
  const rows = []
  const assigned = new Set<string>()
  for (const number of cameras) {
    const m = options.find((x) => x.number === number)
    if (!m?.span) throw Error(number + '번 카메라에서 겹치는 음원을 찾지 못했습니다.')
    if (number === listen && !m.complete) throw Error('전체 구간을 덮는 소리만 주 음원으로 바꿀 수 있습니다.')
    const span = m.span
    const overlaps = (x: Clip) => x.start < span.start + span.len && stop(x) > span.start
    if (q.clips.some((x) => isAudio(x.lane) && x.asset === m.asset.id && overlaps(x)))
      throw Error(number + '번 카메라의 음원이 이미 같은 구간에 있습니다.')
    let lane = layout(q)
      .order.filter(isAudio)
      .find((l) => {
        const strip = q.mixer?.[l]
        return (
          !assigned.has(l) &&
          !q.locks[l] &&
          !q.muted[l] &&
          (!strip || (!strip.mute && !strip.solo && !strip.gain && !strip.balance)) &&
          !q.clips.some((x) => x.lane === l && overlaps(x))
        )
      })
    if (!lane) {
      const next = nextLane(q, 'audio')
      if (!next || !isAudio(next))
        throw Error('사용 가능한 오디오 트랙이 부족합니다. 빈 구간과 믹서를 확인하세요.')
      q = changeTracks(q, { type: 'track', lane: next, action: 'add' })
      lane = next
    }
    const sound = { ...clip(m.asset, span.start, lane), ...span, muted: number !== listen }
    if (!sound.muted && !activeBus(q, sound))
      throw Error('주 음원으로 바꾸려면 믹서의 솔로와 마스터 음소거를 해제하세요.')
    assigned.add(lane)
    q.clips.push(sound)
    rows.push({ number, sound })
  }
  if (listen) {
    const selected = new Set(run)
    q.clips = q.clips.map((x) => (selected.has(x) ? { ...x, muted: true } : x))
  }
  return { project: q, rows, a: first.start, b: end }
}
