import type { Project } from './model.ts'

export const videos = ['V1', 'V2', 'V3', 'V4', 'V5', 'V6', 'V7', 'V8'] as const
export const audios = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8'] as const
export const channels = [...videos, ...audios] as const
export const lanes = ['T1', ...channels] as const
export type Channel = (typeof channels)[number]
export type Lane = (typeof lanes)[number]
export type Sync = { ripple: boolean; insert: boolean }
export const defaultSync: Readonly<Sync> = { ripple: true, insert: false }
export type SyncEdit = { type: 'sync'; lane: Lane; mode: keyof Sync; on: boolean }
export type Layout = {
  order: Channel[]
  names: Partial<Record<Channel, string>>
  sync?: Partial<Record<Lane, Sync>>
}

export function followers(p: Project, mode: keyof Sync, primary?: Lane) {
  const { order, sync } = layout(p)
  return (['T1', ...order] as Lane[]).filter(
    (lane) => !p.locks[lane] && (lane === primary || (sync?.[lane] ?? defaultSync)[mode]),
  )
}
export type TrackEdit = {
  type: 'track'
  lane: Channel
  action: 'add' | 'remove' | 'up' | 'down' | 'rename'
  name?: string
}
export const opName = { add: '추가', remove: '삭제', up: '위로', down: '아래로', rename: '이름 변경' }
export const isAudio = (lane: unknown): lane is (typeof audios)[number] =>
  audios.includes(lane as (typeof audios)[number])
export const isVideo = (lane: unknown): lane is (typeof videos)[number] =>
  videos.includes(lane as (typeof videos)[number])

// Store stable channel IDs in display order. Clip references never change when a row moves.
export function layout(p: Project): Layout {
  if (p.tracks) return p.tracks
  const overlay =
    p.clips.some((c) => c.lane === 'V2') ||
    p.locks.V2 !== undefined ||
    p.muted.V2 !== undefined ||
    p.mixer?.V2
  return { order: overlay ? ['V2', 'V1', 'A1'] : ['V1', 'A1'], names: {} }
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
  const valid = new Set<Lane>(['T1', ...t.order])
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
    if (k === 'T1' || !valid.has(k as Lane) || typeof name !== 'string' || !name.trim() || name.length > 32)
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
    order = [...current.order],
    names = { ...current.names }
  const { lane } = a
  const index = order.indexOf(lane)
  if (!channels.includes(lane)) throw Error('트랙 종류를 확인하세요.')
  const q = { ...p, tracks: { ...current, order, names } }
  if (p.locks[lane]) throw Error(lane + ' 트랙이 잠겨 있습니다.')
  if (a.action === 'add') {
    if (index >= 0) throw Error(lane + ' 트랙이 이미 있습니다.')
    if (isAudio(lane)) order.push(lane)
    else order.unshift(lane)
  } else if (index < 0) throw Error(lane + ' 트랙을 먼저 추가하세요.')
  else if (a.action === 'remove') {
    if (lane === 'A1' || lane === 'V1') throw Error('기본 트랙은 유지해야 합니다.')
    if (p.clips.some((c) => c.lane === lane))
      throw Error('클립이 남아 있습니다. 빈 트랙만 삭제할 수 있습니다.')
    order.splice(index, 1)
    delete names[lane]
    if (current.sync) {
      q.tracks.sync = { ...current.sync }
      delete q.tracks.sync[lane]
    }
    q.muted = { ...p.muted }
    q.locks = { ...p.locks }
    delete q.muted[lane]
    delete q.locks[lane]
    if (p.mixer) {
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
