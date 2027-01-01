import { clip, stop, type Clip, type Project } from './model.ts'
import { cameraRun } from './multicam.ts'
import { micSpan, projectMic } from './camera-mic.ts'
export { micSpan } from './camera-mic.ts'
import { activeBus } from './mixer.ts'
import { changeTracks, isAudio, layout, nextLane } from './tracks.ts'
export type FollowCameraEdit = { type: 'followCameraAudio'; id: string; on: boolean; camera?: number }

export type CameraAudioEdit = { type: 'cameraAudio'; id: string; cameras: number[]; listen?: number }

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

export function followPlan(p: Project, c: Clip) {
  const preview = microphoneOptions(p, c)
  const assets = new Map(preview.options.map(({ asset }) => [asset.id, asset]))
  let fallback = 0,
    silent = 0
  for (const shot of preview.run) {
    const mic = projectMic(
      { ...shot, pinnedMic: undefined, followAudio: true },
      shot.visual && assets.get(shot.visual.id),
    )
    if (shot.visual && mic.asset !== shot.visual.id) fallback++
    if (!assets.get(mic.asset)?.hasSound) silent++
  }
  const issue =
    c.disabled || p.locks[c.lane] || p.muted[c.lane]
      ? '멀티캠 트랙의 잠금과 표시 상태를 확인하세요.'
      : c.muted
        ? '클립 음소거를 먼저 해제하세요. 별도 음원과 중복될 수 있습니다.'
        : !preview.options.some((m) => m.span)
          ? '이 구간에 녹음된 소리가 없습니다.'
          : ''
  return { ...preview, fallback, silent, issue }
}
export function followCameraAudio(p: Project, op: FollowCameraEdit) {
  const c = p.clips.find((x) => x.id === op.id)
  if (!c || typeof op.on !== 'boolean') throw Error('멀티캠 컷과 전환 방식을 확인하세요.')
  const plan = followPlan(p, c)
  const number = op.camera ?? 1
  if (
    !Number.isInteger(number) ||
    number < 1 ||
    number > plan.options.length ||
    (op.on && op.camera !== undefined)
  )
    throw Error('고정할 카메라 번호를 확인하세요. 화면을 따라갈 때는 번호를 생략하세요.')
  const fixed = plan.options[number - 1]
  const pinnedMic = number > 1 ? fixed.asset.id : undefined
  if (pinnedMic && !fixed.complete)
    throw Error(number + '번 녹음이 멀티캠 구간 전체를 덮지 않습니다. 별도 트랙으로 가져오세요.')
  if (plan.issue && (op.on || pinnedMic || c.disabled || p.locks[c.lane] || p.muted[c.lane]))
    throw Error(plan.issue)
  if (!!c.followAudio === op.on && c.pinnedMic === pinnedMic) throw Error('이미 같은 오디오 전환 방식입니다.')
  const selected = new Set(plan.run)
  return {
    ...plan,
    project: {
      ...p,
      clips: p.clips.map((x) => (selected.has(x) ? { ...x, pinnedMic, followAudio: op.on || undefined } : x)),
    },
  }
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
    q.clips = q.clips.map((x) =>
      selected.has(x) ? { ...x, muted: true, pinnedMic: undefined, followAudio: undefined } : x,
    )
  }
  return { project: q, rows, a: first.start, b: end }
}
