import { blank, clip, id, stop, type Asset, type Clip, type Project } from './model.ts'
import { isVideo, videos } from './tracks.ts'

import { cameraSpan, sameAngle, validAngle, validSpan, type Angle } from './camera-time.ts'
export type { Angle } from './camera-time.ts'
export type Switch = { frame: number; camera: number }
export type CameraEdit = { type: 'multicam'; id: string; angles: Angle[]; cuts: Switch[] }
export type CameraRefine =
  | { type: 'cameraRoll'; id: string; frame: number; delta: number }
  | { type: 'cameraReplace'; id: string; frame: number; camera: number }
export function checkAngles(c: Clip, assets: Map<string, Asset>, angles: Angle[]) {
  if (
    !isVideo(c.lane) ||
    c.clock ||
    !Array.isArray(angles) ||
    angles.length < 2 ||
    angles.length > 4 ||
    angles[0]?.id !== c.asset ||
    angles[0]?.delta !== 0 ||
    angles[0]?.drift !== undefined ||
    new Set(angles.map((a) => a?.id)).size !== angles.length ||
    angles.some(
      (a) => !a || assets.get(a.id)?.kind !== 'video' || !validAngle(a, assets.get(c.asset)?.frames ?? 0),
    )
  )
    throw Error('기준 영상을 1번으로 지정하고 서로 다른 동영상 2~4개와 싱크를 확인하세요.')
}

// Never merge a neighbour after its source, sound, grade or other controls have diverged.
function settings(c: Clip) {
  return JSON.stringify({ ...c, id: '', start: 0, len: 0, offset: 0, exit: undefined, visual: undefined })
}
export function cameraRun(p: Project, c: Clip) {
  if (!isVideo(c.lane) || c.clock || !p.assets.some((a) => a.id === c.asset && a.kind === 'video'))
    throw Error('배속을 변경하지 않은 기준 영상을 선택하세요.')
  const run = [c]
  if (c.rig) {
    const lane = p.clips.filter((x) => x.lane === c.lane).sort((a, b) => a.start - b.start)
    const index = lane.findIndex((x) => x.id === c.id)
    const sig = settings(c)
    const matches = (a: Clip, b: Clip) => !a.exit && stop(a) === b.start && a.offset + a.len === b.offset
    let left = index,
      right = index
    while (left > 0 && matches(lane[left - 1], lane[left]) && settings(lane[left - 1]) === sig) left--
    while (
      right + 1 < lane.length &&
      matches(lane[right], lane[right + 1]) &&
      settings(lane[right + 1]) === sig
    )
      right++
    run.splice(0, 1, ...lane.slice(left, right + 1))
  }
  const first = run[0],
    end = stop(run[run.length - 1])
  const angles: Angle[] = c.rig ? c.rig.slice() : [{ id: c.asset, delta: 0 }]
  if (!c.rig && c.visual && c.visual.id !== c.asset) angles.push(c.visual)
  if (!c.rig && !c.visual) {
    const alt = p.assets.find((a) => a.kind === 'video' && a.id !== c.asset)
    if (alt) angles.push({ id: alt.id, delta: 0 })
  }
  const cuts = run.map((x) => ({
    frame: x.start,
    camera: x.visual ? angles.findIndex((a) => sameAngle(a, x.visual!)) + 1 : 1,
  }))
  if (cuts.some((cut) => !cut.camera))
    throw Error('기준 영상과 동일한 원본의 다른 시간대는 멀티캠으로 사용할 수 없습니다.')
  return { run, first, end, angles, cuts: cuts.filter((x, i) => i === 0 || x.camera !== cuts[i - 1].camera) }
}
// Sorted cut starts are inclusive. Even a long take only needs one search per frame.
export function cutIndex(cuts: Switch[], f: number) {
  let lo = 0,
    hi = cuts.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (cuts[mid].frame <= f) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}
export function activeCamera(cuts: Switch[], f: number) {
  return cuts[cutIndex(cuts, f)]?.camera ?? 1
}
export function switchAt(cuts: Switch[], frame: number, camera: number) {
  const sorted = [...cuts.filter((x) => x.frame !== frame), { frame, camera }].sort(
    (a, b) => a.frame - b.frame,
  )
  return sorted.filter((x, i) => !i || x.camera !== sorted[i - 1].camera)
}
// A rolled boundary must be valid in both source files, including any negative sync offset.
export function switchBounds(
  cuts: Switch[],
  index: number,
  first: Clip,
  end: number,
  angles: Angle[],
  assets: Map<string, Asset>,
  incoming = 0,
  outgoing = 0,
) {
  if (index <= 0 || !cuts[index]) return null
  const prev = cuts[index - 1],
    next = cuts[index]
  const left = angles[prev.camera - 1],
    right = angles[next.camera - 1]
  const start = first.start - first.offset
  const hi = end - start
  const nextSource = cameraSpan(right, first.offset, hi, assets.get(right.id)!.frames)
  const prevSource = cameraSpan(left, first.offset, hi, assets.get(left.id)!.frames)
  const min = Math.max(prev.frame + 1, start + nextSource.a, first.start + (index === 1 ? incoming : 0))
  const max = Math.min(
    (cuts[index + 1]?.frame ?? end) - 1,
    start + prevSource.b,
    end - (index === cuts.length - 1 ? outgoing : 0),
  )
  return max >= min ? { min, max } : null
}
export function moveSwitch(cuts: Switch[], end: number, index: number, frame: number) {
  const limit = cuts[index + 1]?.frame ?? end
  if (
    !Number.isSafeInteger(frame) ||
    !cuts[index] ||
    index <= 0 ||
    frame <= cuts[index - 1].frame ||
    frame >= limit
  )
    throw Error('첫 전환은 고정입니다. 양쪽 컷에 한 프레임 이상 남기세요.')
  if (frame === cuts[index].frame) return cuts
  return cuts.with(index, { ...cuts[index], frame })
}
export function refineSwitch(cuts: Switch[], end: number, op: CameraRefine) {
  const i = cutIndex(cuts, op.frame)
  if (!Number.isSafeInteger(op.frame) || i < 0 || op.frame >= end)
    throw Error('멀티캠 구간 안의 프레임을 선택하세요.')
  if (op.type === 'cameraRoll') {
    if (!Number.isSafeInteger(op.delta) || !op.delta) throw Error('이동할 프레임 수를 확인하세요.')
    return moveSwitch(cuts, end, i, cuts[i].frame + op.delta)
  }
  return switchAt(cuts, cuts[i].frame, op.camera)
}
export function cutCameras(p: Project, c: Clip, action: CameraEdit | CameraRefine) {
  const assets = new Map(p.assets.map((a) => [a.id, a]))
  const session = cameraRun(p, c)
  const { run, first, end } = session
  if (action.type !== 'multicam' && !c.rig) throw Error('먼저 멀티캠 편집을 적용하세요.')
  const angles = action.type === 'multicam' ? action.angles : session.angles
  const cuts = action.type === 'multicam' ? action.cuts : refineSwitch(session.cuts, end, action)
  checkAngles(c, assets, angles)
  if (!Array.isArray(cuts) || cuts.length > 3000 || cuts[0]?.frame !== first.start)
    throw Error('첫 전환은 기준 클립의 시작점에 놓으세요. 최대 3,000컷까지 지원합니다.')
  const previous = new Map(run.map((x) => [x.start, x.id]))
  const sameOrder = run.length === cuts.length && cuts.every((x, i) => session.cuts[i]?.camera === x.camera)
  const parts = cuts.map(({ frame, camera }, i) => {
    const angle = angles[camera - 1]
    const len = (cuts[i + 1]?.frame ?? end) - frame
    if (
      !Number.isSafeInteger(frame) ||
      !Number.isInteger(camera) ||
      !angle ||
      len < 1 ||
      frame >= end ||
      cuts[i - 1]?.camera === camera
    )
      throw Error('전환 순서와 카메라 번호를 확인하세요.')
    const offset = first.offset + frame - first.start
    const source = assets.get(angle.id)!
    if (!validSpan(angle, offset, len, source.frames))
      throw Error(camera + '번 카메라의 원본 구간을 벗어납니다. 전환점이나 싱크를 조정하세요.')
    return {
      ...first,
      id: sameOrder ? run[i].id : (previous.get(frame) ?? id()),
      rig: angles,
      start: frame,
      len,
      offset,
      visual: camera === 1 ? undefined : angle,
      exit: i === cuts.length - 1 ? run[run.length - 1].exit : undefined,
    }
  })
  const incoming = p.clips.find((x) => x.exit?.target === first.id)?.exit
  if ((incoming && parts[0].len < incoming.frames) || (parts.at(-1)!.exit?.frames ?? 0) > parts.at(-1)!.len)
    throw Error('양 끝의 영상 전환에 충분한 길이를 남겨 주세요.')
  const removed = new Set(run)
  return p.clips.flatMap((x) => (x === first ? parts : removed.has(x) ? [] : [x]))
}

// All quadrants are decoded by one PlayQueue, so scrubs, pauses and live
// camera changes use one audio clock. Changing a cut never restarts decoding.
export function cameraGrid(p: Project, first: Clip, end: number, angles: Angle[], stacked = false) {
  const grid = blank()
  grid.assets = p.assets
  grid.looks = p.looks
  grid.tracks = { order: ['V4', 'V3', 'V2', 'V1', 'A1'], names: {} }
  grid.clips = angles.flatMap((angle, i) => {
    const a = p.assets.find((x) => x.id === angle.id)!
    const range = cameraSpan(angle, first.offset, first.offset + end - first.start, a.frames)
    const skip = range.a - first.offset
    const len = range.b - range.a
    const ref = angle.drift ? p.assets.find((x) => x.id === first.asset)! : a
    if (len < 1) return []
    return [
      {
        ...clip(ref, first.start + skip, videos[i]),
        len,
        offset: angle.drift ? range.a : range.a + angle.delta,
        ...(angle.drift ? { visual: angle } : {}),
        scale: 50,
        x: !stacked && i % 2 ? 25 : -25,
        y: i < (stacked ? 1 : 2) ? -25 : 25,
        muted: i !== 0,
      },
    ]
  })
  return grid
}
