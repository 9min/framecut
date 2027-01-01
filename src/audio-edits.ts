import type { Clip, Project } from './model.ts'
import { flat, type Bus } from './mixer.ts'
import { changeTracks, isAudio, isVideo, layout, nextLane, type audios } from './tracks.ts'

export type AudioLane = (typeof audios)[number]
export type DetachEdit = { type: 'detachAudio'; id: string; lane?: AudioLane }

// Keep the clip mix unchanged on auto placement. Explicit destinations opt into
// an existing channel's mix so dialogue can be routed through a chosen bus.
export function audioTarget(p: Project, c: Clip, requested?: AudioLane) {
  if (
    !isVideo(c.lane) ||
    c.clock?.from === 0 ||
    !p.assets.some((a) => a.id === c.asset && a.kind === 'video' && a.hasSound)
  )
    throw Error('소리가 있는 영상 클립을 선택하세요.')
  if (p.locks[c.lane]) throw Error(c.lane + ' 트랙이 잠겨 있습니다.')
  if (c.muted) throw Error('이미 음소거된 영상입니다. 내장 소리를 먼저 확인하세요.')
  return matchingTrack(p, c, requested)
}
function matchingTrack(p: Project, c: Clip, requested?: AudioLane, skip?: AudioLane) {
  const source = p.mixer?.[c.lane as Bus] ?? flat
  const muted = !!p.muted[c.lane]
  const usable = (l: AudioLane) =>
    l !== skip &&
    !p.locks[l] &&
    !p.clips.some((x) => x.lane === l && x.start < c.start + c.len && x.start + x.len > c.start)
  const available = layout(p).order.filter(isAudio)
  if (requested) {
    if (!available.includes(requested) || !usable(requested))
      throw Error('분리할 오디오 트랙의 잠금과 빈 구간을 확인하세요.')
    return { project: p, lane: requested }
  }
  for (const lane of available) {
    const dest = p.mixer?.[lane] ?? flat
    if (
      usable(lane) &&
      !!p.muted[lane] === muted &&
      source.mute === dest.mute &&
      source.solo === dest.solo &&
      source.balance === dest.balance &&
      source.gain === dest.gain
    )
      return { project: p, lane }
  }
  const next = nextLane(p, 'audio')
  if (!next || !isAudio(next)) throw Error('같은 믹서 설정으로 분리할 빈 오디오 트랙이 없습니다.')
  const project = changeTracks(p, { type: 'track', action: 'add', lane: next })
  if (source !== flat) project.mixer = { ...p.mixer, [next]: { ...source } }
  if (muted) project.muted = { ...p.muted, [next]: true }
  return { project, lane: next }
}

export type SeparateEdit = { type: 'splitStereo'; id: string }

export function splitTargets(p: Project, c: Clip) {
  const asset = p.assets.find((a) => a.id === c.asset)
  if (!asset?.hasSound || c.clock?.from === 0 || (!isVideo(c.lane) && !isAudio(c.lane)))
    throw Error('소리가 있는 영상이나 오디오를 선택하세요.')
  if ((asset.info?.channels ?? 0) < 2) throw Error('좌우 채널이 확인된 원본을 선택하세요.')
  if (c.muted) throw Error('이미 음소거된 클립입니다. 분리된 소리 클립을 선택하세요.')
  if (c.audioChannels && c.audioChannels !== 'stereo')
    throw Error('소스 채널을 원본으로 되돌린 뒤 분리하세요.')
  if (c.group) throw Error('클립 묶음을 먼저 해제하세요.')
  if (p.locks[c.lane]) throw Error(c.lane + ' 트랙이 잠겨 있습니다.')
  return matchingPair(p, c)
}
export function matchingPair(p: Project, c: Clip) {
  const left = isAudio(c.lane) ? { project: p, lane: c.lane } : matchingTrack(p, c)
  const right = matchingTrack(left.project, c, undefined, left.lane)
  return { project: right.project, left: left.lane, right: right.lane }
}

export type PairEdit = { type: 'pairAudio'; id: string; audioId: string; mode: 'move' | 'link' | 'merge' }
export const pairLabels = {
  move: '오디오 싱크 맞추기',
  link: '영상과 오디오 연결',
  merge: '오디오 다시 합치기',
}

function sameSourceClock(video: Clip, audio: Clip) {
  const u = video.clock,
    v = audio.clock
  return (
    u?.from !== 0 &&
    u?.from === v?.from &&
    u?.to === v?.to &&
    u?.lo === v?.lo &&
    u?.hi === v?.hi &&
    u?.duration === v?.duration &&
    u?.reverse === v?.reverse
  )
}

export function audioPairs(p: Project, chosen: Clip[]) {
  if (chosen.length < 1 || chosen.length > 2) return []
  const first = chosen[0]
  if (!p.assets.some((a) => a.id === first.asset && a.kind === 'video' && a.hasSound)) return []
  const sound = isAudio(first.lane)
  const pairs = []
  for (const other of chosen.length === 2 ? [chosen[1]] : p.clips) {
    const video = sound ? other : first,
      audio = sound ? first : other
    if (
      !isVideo(video.lane) ||
      !isAudio(audio.lane) ||
      !video.muted ||
      video.asset !== audio.asset ||
      !sameSourceClock(video, audio) ||
      video.offset >= audio.offset + audio.len ||
      audio.offset >= video.offset + video.len
    )
      continue
    const aligned = video.start + audio.offset - video.offset
    pairs.push({ video, audio, aligned, drift: audio.start - aligned })
  }
  return pairs
}

// Speed changes only follow a complete, unambiguous linked pair. A J/L
// cut or a manually grouped montage must keep its independent boundaries.
export function speedPartner(p: Project, c: Clip) {
  if (!c.group || c.rig || c.visual) return
  const set = p.clips.filter((x) => x.group === c.group)
  if (set.length !== 2) return
  const other = set.find((x) => x.id !== c.id)
  if (
    !other ||
    other.rig ||
    other.visual ||
    other.start !== c.start ||
    c.len !== other.len ||
    c.offset !== other.offset
  )
    return
  if (audioPairs(p, [c, other]).length === 1) return other
}

export type AudioPair = ReturnType<typeof audioPairs>[number]
export function pairLimits(p: Project, { video: v, audio: a, aligned, drift }: AudioPair) {
  const busV = p.mixer?.[v.lane as Bus] ?? flat
  const busA = p.mixer?.[a.lane as Bus] ?? flat
  const linked = !!a.group && v.group === a.group
  const grouped =
    (v.group || a.group) &&
    (!linked || p.clips.some((c) => c.group === v.group && c.id !== v.id && c.id !== a.id))
  const locked = p.locks[v.lane] || p.locks[a.lane]
  const blocked = locked
    ? '두 트랙의 잠금을 먼저 해제하세요.'
    : grouped
      ? '다른 클립과의 그룹을 먼저 해제하세요.'
      : ''
  const collision = p.clips.some(
    (c) => c.id !== a.id && c.lane === a.lane && c.start < aligned + a.len && c.start + c.len > aligned,
  )
  const sameMix =
    !!p.muted[v.lane] === !!p.muted[a.lane] &&
    busV.balance === busA.balance &&
    busV.gain === busA.gain &&
    busV.mute === busA.mute &&
    busV.solo === busA.solo
  return {
    linked,
    move:
      blocked ||
      (!drift
        ? '이미 동기화되어 있습니다.'
        : aligned < 0
          ? '오디오가 시퀀스 시작보다 앞섭니다.'
          : collision
            ? '이동할 위치에 다른 오디오가 있습니다.'
            : ''),
    link: blocked || (linked ? '이미 연결된 클립입니다.' : drift ? '먼저 오디오 싱크를 맞추세요.' : ''),
    merge:
      blocked ||
      (drift
        ? '먼저 오디오 싱크를 맞추세요.'
        : a.start !== v.start || a.len !== v.len
          ? '두 클립의 시작과 끝을 같게 맞추세요.'
          : !!a.disabled !== !!v.disabled
            ? '두 클립의 사용 상태를 같게 맞추세요.'
            : !sameMix
              ? '두 트랙의 믹서와 음소거 설정을 같게 맞추세요.'
              : ''),
  }
}

export function joinAudio(p: Project, edit: PairEdit) {
  const clips = p.clips.filter((c) => c.id === edit.id || c.id === edit.audioId)
  const pair = clips.length === 2 ? audioPairs(p, clips)[0] : undefined
  if (!pair || pair.video.id !== edit.id || pair.audio.id !== edit.audioId)
    throw Error('같은 원본 구간을 사용하는 음소거 영상과 분리된 오디오를 지정하세요.')
  const reason = pairLimits(p, pair)[edit.mode]
  if (reason) throw Error(reason)
  const { video, audio, aligned } = pair
  if (edit.mode === 'move') return p.clips.map((c) => (c === audio ? { ...audio, start: aligned } : c))
  if (edit.mode === 'link') {
    const group = crypto.randomUUID()
    return p.clips.map((c) => (c === audio || c === video ? { ...c, group } : c))
  }
  if (edit.mode !== 'merge') throw Error('오디오 연결 작업을 확인하세요.')
  const { muted, gain, audioChannels, fadeIn, fadeOut, volume, clock } = audio
  return p.clips
    .filter((c) => c !== audio)
    .map((c) =>
      c === video
        ? {
            ...video,
            group: undefined,
            muted,
            gain,
            audioChannels,
            eq: audio.eq,
            fadeIn,
            fadeOut,
            volume,
            clock,
          }
        : c,
    )
}
