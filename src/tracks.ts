import { id } from './primitives.ts'
import type { Project } from './model.ts'

export const videos = ['V1', 'V2', 'V3', 'V4', 'V5', 'V6', 'V7', 'V8'] as const
export const audios = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8'] as const
export const channels = [...videos, ...audios] as const
export const textLanes = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8'] as const
export type TextLane = (typeof textLanes)[number]
export const lanes = [...textLanes, ...channels] as const
export const isText = (lane: unknown): lane is TextLane => textLanes.includes(lane as TextLane)
export const sameKind = (a: Lane, b: Lane) => isText(a) === isText(b) && isAudio(a) === isAudio(b)
export type Channel = (typeof channels)[number]
export type Lane = (typeof lanes)[number]
export type Sync = { ripple: boolean; insert: boolean }
export const defaultSync: Readonly<Sync> = { ripple: true, insert: false }
export type SyncEdit = { type: 'sync'; lane: Lane; mode: keyof Sync; on: boolean }
export type Layout = {
  order: Channel[]
  names: Partial<Record<Lane, string>>
  text?: TextLane[]
  target?: TextLane
  sync?: Partial<Record<Lane, Sync>>
}

const defaultText: readonly TextLane[] = ['T1']
export const textRows = (t: Layout) => t.text ?? defaultText
export const captionTarget = (p: Project): TextLane => p.tracks?.target ?? 'T1'
export const rows = (t: Layout): Lane[] => [...textRows(t), ...t.order]

export function followers(p: Project, mode: keyof Sync, primary?: Lane) {
  const t = layout(p),
    sync = t.sync
  return rows(t).filter((lane) => !p.locks[lane] && (lane === primary || (sync?.[lane] ?? defaultSync)[mode]))
}
export type TrackEdit = {
  type: 'track'
  lane: Lane
  action: 'add' | 'remove' | 'up' | 'down' | 'rename'
  name?: string
}
export const opName = { add: '추가', remove: '삭제', up: '위로', down: '아래로', rename: '이름 변경' }
export const isAudio = (lane: unknown): lane is (typeof audios)[number] =>
  audios.includes(lane as (typeof audios)[number])
export const isVideo = (lane: unknown): lane is (typeof videos)[number] =>
  videos.includes(lane as (typeof videos)[number])

// Store stable channel IDs in display order. Clip references never change when a row moves.
export function layout(p: Project, hasV2?: boolean): Layout {
  if (p.tracks) return p.tracks
  const overlay =
    (hasV2 ?? p.clips.some((c) => c.lane === 'V2')) ||
    p.locks.V2 !== undefined ||
    p.muted.V2 !== undefined ||
    p.mixer?.V2
  return { order: overlay ? ['V2', 'V1', 'A1'] : ['V1', 'A1'], names: {} }
}
export const nextText = (p: Project) => {
  const used = textRows(layout(p))
  return textLanes.find((l) => !used.includes(l))
}
export function nextLane(p: Project, kind: 'video' | 'audio') {
  const used = layout(p).order
  return (kind === 'video' ? videos : audios).find((l) => !used.includes(l))
}
export function validateTracks(p: Project) {
  const t = layout(p)
  if (
    !t ||
    !Array.isArray(t.order) ||
    !t.names ||
    typeof t.names !== 'object' ||
    Array.isArray(t.names) ||
    t.order.length > channels.length ||
    !t.order.includes('V1') ||
    !t.order.includes('A1') ||
    new Set(t.order).size !== t.order.length ||
    t.order.some((l, i) => !channels.includes(l) || (isVideo(l) && isAudio(t.order[i - 1])))
  )
    throw Error('트랙 순서가 올바르지 않습니다.')
  if (
    t.text !== undefined &&
    (!Array.isArray(t.text) ||
      !t.text.includes('T1') ||
      t.text.length > textLanes.length ||
      new Set(t.text).size !== t.text.length ||
      !t.text.every(isText))
  )
    throw Error('자막 트랙 순서를 확인하세요.')
  if (t.target !== undefined && !textRows(t).includes(t.target)) throw Error('편집할 자막 트랙을 확인하세요.')
  const valid = new Set<Lane>(rows(t))
  if (t.sync !== undefined) {
    if (
      !t.sync ||
      typeof t.sync !== 'object' ||
      Array.isArray(t.sync) ||
      Object.entries(t.sync).some(
        ([lane, v]) =>
          !valid.has(lane as Lane) ||
          !v ||
          Object.keys(v).length !== 2 ||
          typeof v.insert !== 'boolean' ||
          typeof v.ripple !== 'boolean',
      )
    )
      throw Error('트랙 동기화 설정을 확인하세요.')
  }
  for (const [k, name] of Object.entries(t.names)) {
    if (!valid.has(k as Lane) || typeof name !== 'string' || !name.trim() || name.length > 32)
      throw Error('트랙 이름을 확인하세요.')
  }
  for (const flags of [p.locks, p.muted]) {
    if (
      !flags ||
      typeof flags !== 'object' ||
      Array.isArray(flags) ||
      Object.entries(flags).some(([name, v]) => !valid.has(name as Lane) || typeof v !== 'boolean')
    )
      throw Error('트랙 상태를 확인하세요.')
  }
  if (p.mixer && Object.keys(p.mixer).some((l) => l !== 'master' && !t.order.includes(l as Channel)))
    throw Error('믹서 트랙을 먼저 추가하세요.')
  return valid
}
export function changeTracks(p: Project, a: TrackEdit): Project {
  const current = layout(p),
    names = { ...current.names }
  const { lane } = a
  if (!lanes.includes(lane)) throw Error('트랙 종류를 확인하세요.')
  const tracks: Layout = { ...current, names }
  // Keep video and audio order separate from the caption stack in older projects.
  const order: Lane[] = isText(lane)
    ? (tracks.text = [...textRows(current)])
    : (tracks.order = [...current.order])
  const index = order.indexOf(lane)
  const q = { ...p, tracks }
  if (p.locks[lane]) throw Error(lane + ' 트랙이 잠겨 있습니다.')
  if (a.action === 'add') {
    if (index >= 0) throw Error(lane + ' 트랙이 이미 있습니다.')
    if (isText(lane)) tracks.target = lane
    if (isAudio(lane)) order.push(lane)
    else order.unshift(lane)
  } else if (index < 0) throw Error(lane + ' 트랙을 먼저 추가하세요.')
  else if (a.action === 'remove') {
    if (lane === 'A1' || lane === 'V1' || lane === 'T1') throw Error('기본 트랙은 유지해야 합니다.')
    if (p.clips.some((c) => c.lane === lane))
      throw Error('클립이 남아 있습니다. 빈 트랙만 삭제할 수 있습니다.')
    order.splice(index, 1)
    if (tracks.target === lane) delete tracks.target
    delete names[lane]
    if (current.sync) {
      q.tracks.sync = { ...current.sync }
      delete q.tracks.sync[lane]
    }
    q.muted = { ...p.muted }
    q.locks = { ...p.locks }
    delete q.muted[lane]
    delete q.locks[lane]
    if (p.mixer && !isText(lane)) {
      q.mixer = { ...p.mixer }
      delete q.mixer[lane]
    }
  } else if (a.action === 'up' || a.action === 'down') {
    const j = index + (a.action === 'up' ? -1 : 1)
    const other = order[j]
    if (!other || isAudio(lane) !== isAudio(other))
      throw Error('같은 종류의 트랙 안에서만 이동할 수 있습니다.')
    if (p.locks[other]) throw Error(other + ' 트랙이 잠겨 있습니다.')
    order[j] = lane
    order[index] = other
  }
  if (a.action === 'rename' || (a.action === 'add' && a.name !== undefined)) {
    const name = a.name?.trim()
    if (name) names[lane] = name
    else delete names[lane]
  }
  return q
}

export type CaptionTrackEdit = {
  type: 'captionTrack'
  action: 'target' | 'solo' | 'duplicate'
  lane: TextLane
  name?: string
}
export function switchCaptions(p: Project, a: CaptionTrackEdit): Project {
  const t = layout(p)
  if (!textRows(t).includes(a.lane)) throw Error('먼저 자막 트랙을 추가하세요.')
  if (a.action !== 'duplicate' && a.name !== undefined) throw Error('이름은 복제할 때만 지정하세요.')
  let target = a.lane
  if (a.action === 'duplicate') {
    const free = nextText(p)
    if (!free) throw Error('자막 트랙은 여덟 개까지 만들 수 있습니다.')
    const copies = p.clips
      .filter((c) => c.lane === a.lane)
      .map((c) => ({ ...c, id: id(), lane: free, group: undefined }))
    if (!copies.length) throw Error('복제할 자막이 없습니다.')
    const q = changeTracks(p, {
      type: 'track',
      action: 'add',
      lane: free,
      name: a.name ?? (t.names[a.lane] ?? a.lane).slice(0, 28) + ' 사본',
    })
    p = { ...q, clips: [...p.clips, ...copies] }
    target = free
  }
  const tracks = { ...layout(p), target }
  if (a.action === 'target') return { ...p, tracks }
  const muted = { ...p.muted }
  for (const l of textRows(tracks)) muted[l] = l !== target
  return { ...p, tracks, muted }
}
