import { blank, clip, id, stop, type Asset, type Clip, type Project } from './model.ts'
import { isVideo, videos } from './tracks.ts'

export type Angle = { id: string; delta: number }
export type Switch = { frame: number; camera: number }
export type CameraEdit = { type: 'multicam'; id: string; angles: Angle[]; cuts: Switch[] }
export function checkAngles(c: Clip, assets: Map<string, Asset>, angles: Angle[]) {
  if (
    !isVideo(c.lane) ||
    c.clock ||
    !Array.isArray(angles) ||
    angles.length < 2 ||
    angles.length > 4 ||
    angles[0]?.id !== c.asset ||
    angles[0]?.delta !== 0 ||
    new Set(angles.map((a) => a.id)).size !== angles.length ||
    angles.some(
      (a) =>
        assets.get(a.id)?.kind !== 'video' || !Number.isSafeInteger(a.delta) || Math.abs(a.delta) > 2592000,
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
    camera: x.visual ? angles.findIndex((a) => a.id === x.visual!.id && a.delta === x.visual!.delta) + 1 : 1,
  }))
  if (cuts.some((cut) => !cut.camera))
    throw Error('기준 영상과 동일한 원본의 다른 시간대는 멀티캠으로 사용할 수 없습니다.')
  return { run, first, end, angles, cuts: cuts.filter((x, i) => i === 0 || x.camera !== cuts[i - 1].camera) }
}
export function activeCamera(cuts: Switch[], f: number) {
  return cuts.findLast((cut) => cut.frame <= f)?.camera ?? 1
}
export function switchAt(cuts: Switch[], frame: number, camera: number) {
  const sorted = [...cuts.filter((x) => x.frame !== frame), { frame, camera }].sort(
    (a, b) => a.frame - b.frame,
  )
  return sorted.filter((x, i) => !i || x.camera !== sorted[i - 1].camera)
}
export function cutCameras(p: Project, c: Clip, { angles, cuts }: CameraEdit) {
  const assets = new Map(p.assets.map((a) => [a.id, a]))
  checkAngles(c, assets, angles)
  const { run, first, end } = cameraRun(p, c)
  if (!Array.isArray(cuts) || cuts.length > 3000 || cuts[0]?.frame !== first.start)
    throw Error('첫 전환은 기준 클립의 시작점에 놓으세요. 최대 3,000컷까지 지원합니다.')
  const previous = new Map(run.map((x) => [x.start, x.id]))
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
    if (offset + angle.delta < 0 || offset + angle.delta + len > source.frames)
      throw Error(camera + '번 카메라의 원본 구간을 벗어납니다. 전환점이나 싱크를 조정하세요.')
    return {
      ...first,
      id: previous.get(frame) ?? id(),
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
  grid.tracks = { order: ['V4', 'V3', 'V2', 'V1', 'A1'], names: {} }
  grid.clips = angles.flatMap(({ id, delta }, i) => {
    const a = p.assets.find((x) => x.id === id)!
    const offset = first.offset + delta
    const skip = Math.max(0, -offset)
    const len = Math.min(end - first.start, a.frames - offset) - skip
    if (len < 1) return []
    return [
      {
        ...clip(a, first.start + skip, videos[i]),
        len,
        offset: offset + skip,
        scale: 50,
        x: !stacked && i % 2 ? 25 : -25,
        y: i < (stacked ? 1 : 2) ? -25 : 25,
        muted: i !== 0,
      },
    ]
  })
  return grid
}
