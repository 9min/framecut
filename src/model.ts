import { markerBatch, type MarkerEdit } from './marker-edits.ts'
import { sourceColor, type SourceColorEdit } from './source-color.ts'
import { blendModes, type BlendMode } from './blends.ts'
import type { MediaInfo } from './media-info.ts'
import { checkNotes, changeNotes, rippleNotes, type FrameNote, type NoteEdit } from './notes.ts'
import {
  sequenceEdit,
  sequencePlacement,
  checkSequenceClip,
  validateSequences,
  type Sequence,
  type Focus,
  type SequenceEdit,
} from './sequences.ts'
import { expandSequence } from './expand-sequence.ts'
import { alignRecording, type RecordingEdit } from './recording.ts'
import { addAdjustment, checkLayer, type AdjustmentEdit } from './adjustment.ts'
import { validAngle, validSpan, sameAngle } from './camera-time.ts'
import { manageSequence, type ManageSequence } from './sequence-catalog.ts'
import { fitSequence, type FitSequence } from './fit-sequence.ts'
import { cameraCrossfade, type CameraCrossfade } from './camera-crossfade.ts'
import { flattenCamera, type FlattenCamera } from './flatten-camera.ts'
import { soundSource, soundingClip, micSpan } from './camera-mic.ts'
import {
  cameraAudio,
  followCameraAudio,
  type FollowCameraEdit,
  type CameraAudioEdit,
} from './camera-audio.ts'
import { checkAngles, cutCameras, type CameraEdit, type CameraRefine, type Angle } from './multicam.ts'
import { validEQ, activeEQ, type Equalizer } from './equalizer.ts'
import { channelModes, type ChannelMode } from './audio-channels.ts'
import { checkVolume, volumeEdit, type VolumePoint, type VolumeEdit } from './volume.ts'
import {
  speedPartner,
  audioTarget,
  splitTargets,
  joinAudio,
  type SeparateEdit,
  type DetachEdit,
  type PairEdit,
} from './audio-edits.ts'
import {
  checkPresets,
  changePresets,
  applyPreset,
  type ColorPreset,
  type PresetEdit,
} from './color-presets.ts'
import { transfer, type PasteAttributes } from './attributes.ts'
import { validTone, type Tone } from './tone.ts'
import { checkGrade, checkLooks, grading, type Look, type Grade, type GradeEdit } from './grade.ts'
import { checkStyle, styleClips, type TitleEdit, type TitleStyle } from './titles.ts'
import { checkMixer, flat, type Mixer, type MixerEdit } from './mixer.ts'
import { exitEdit, normalizeExits, validateExit, type Exit, type TransitionEdit } from './transitions.ts'
import { replaceSource, type ReplaceSource } from './replace-source.ts'
import { checkClock, timing, type DurationEdit, type SpeedEdit, type HoldEdit, type Clock } from './retime.ts'
import { batch, type BatchEdit } from './selection.ts'
import { crossfade, type CrossfadeEdit } from './crossfade.ts'
import { checkFade, setFade, type Fade, type FadeEdit } from './fades.ts'
import { applyPath, type MaskPath } from './mask-path.ts'
import { axes, keyEdit, checkMotion, type MotionEdit, type Point } from './motion.ts'
import { FPS, id, SR, SPF } from './primitives.ts'
export { FPS, id, SR, SPF }
import {
  type Lane,
  type audios,
  type Layout,
  type TrackEdit,
  type CaptionTrackEdit,
  sameKind,
  isText,
  rows,
  switchCaptions,
  type SyncEdit,
  followers,
  defaultSync,
  changeTracks,
  validateTracks,
  isAudio,
  isVideo,
  layout,
} from './tracks.ts'
export { lanes, type Lane } from './tracks.ts'
export type SourceSound = 'off' | (typeof audios)[number]
export type Asset = {
  info?: MediaInfo
  id: string
  name: string
  kind: 'image' | 'video' | 'audio'
  frames: number
  width: number
  height: number
  hasSound: boolean
  sourceTag?: string
  sourceColor?: ColorPreset
  poster: string
  strip: string
  peaks?: number[]
  url?: string
}
export type Clip = Tone & {
  id: string
  exit?: Exit
  clock?: Clock
  grade?: Grade
  style?: TitleStyle
  group?: string
  disabled?: boolean
  color?: 'mint' | 'blue' | 'pink' | 'orange' | 'purple'
  motion?: Point[]
  audioChannels?: ChannelMode
  eq?: Equalizer
  volume?: VolumePoint[]
  fadeIn?: Fade
  fadeOut?: Fade
  asset: string
  visual?: Angle
  rig?: Angle[]
  followAudio?: boolean
  pinnedMic?: string
  adjustment?: true
  sequence?: string
  lane: Lane
  start: number
  len: number
  offset: number
  text: string
  size: number
  x: number
  y: number
  scale: number
  angle: number
  opacity: number
  blend?: BlendMode
  gain: number
  muted: boolean
  brightness: number
  contrast: number
  saturation: number
}
export type Project = {
  version: 1
  sequences?: Sequence[]
  focus?: Focus
  id: string
  title: string
  assets: Asset[]
  clips: Clip[]
  tracks?: Layout
  looks?: Look[]
  colorPresets?: ColorPreset[]
  mixer?: Mixer
  locks: Partial<Record<Lane, boolean>>
  muted: Partial<Record<Lane, boolean>>
  markers: number[]
  notes?: FrameNote[]
  ratio: '16:9' | '9:16' | '1:1'
}
export type Range = { a: number; b: number }
export const stop = (c: Clip) => c.start + c.len
export const at = (c: Clip, f: number) => c.start <= f && f < stop(c)
export const duration = (p: Project) => p.clips.reduce((d, c) => Math.max(d, stop(c)), 0)
export const clamp = (x: number, a: number, b: number) => Math.min(Math.max(x, a), b)
export const tc = (f: number) =>
  [Math.floor(f / 108000), Math.floor(f / 1800) % 60, Math.floor(f / 30) % 60, Math.floor(f) % 30]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
export const short = (f: number) => tc(f).slice(f >= 108000 ? 0 : 3, 8)
export function parseTc(s: string) {
  const parts = s.trim().split(':').map(Number)
  if (parts.some((n) => !Number.isFinite(n) || n < 0) || parts.length > 4)
    throw Error('시간을 초 또는 시:분:초:프레임으로 입력하세요.')
  if (parts.length === 1) return Math.round(parts[0] * FPS)
  if (parts.length === 4) return (parts[0] * 3600 + parts[1] * 60 + parts[2]) * FPS + parts[3]
  return Math.round(parts.reduce((n, x) => n * 60 + x, 0) * FPS)
}
export function blank(): Project {
  return {
    version: 1,
    id: id(),
    title: '새 프로젝트',
    assets: [],
    clips: [],
    markers: [],
    locks: {},
    muted: {},
    ratio: '16:9',
  }
}
export function clip(asset: Asset | undefined, start: number, lane?: Lane): Clip {
  return {
    id: id(),
    asset: asset?.id || '',
    start,
    len: asset?.frames || 90,
    lane: lane ?? (asset ? (asset.kind === 'audio' ? 'A1' : 'V1') : 'T1'),
    offset: 0,
    text: asset ? '' : '새 자막',
    size: 62,
    x: 0,
    y: asset ? 0 : 37,
    scale: 100,
    angle: 0,
    opacity: 100,
    gain: 0,
    muted: false,
    brightness: 100,
    contrast: 100,
    saturation: 100,
  }
}
export function demo(peaks: number[]): Project {
  const p = blank()
  p.title = '알프스 여행 필름'
  p.assets = [15708456, 4087304, 16290365, 15448879, 9974249, 5688784].map((n, i) => ({
    id: String(n),
    name:
      ['Dolomites', 'Pine Forest', 'Glacier Creek', 'Cloud Peak', 'Garda Lake', 'Golden Hour'][i] + '.mp4',
    kind: 'video',
    frames: 240,
    width: 1280,
    height: 720,
    hasSound: false,
    url: '/demo/' + n + '.mp4',
    poster: '/demo/' + n + '.jpg',
    strip: '/demo/' + n + '-strip.jpg',
  }))
  p.assets.push({
    id: 'music',
    name: 'Altitude.m4a',
    kind: 'audio',
    frames: 960,
    width: 0,
    height: 0,
    poster: '',
    strip: '',
    hasSound: true,
    url: '/demo/Altitude.m4a',
    peaks,
  })
  let playhead = 0
  p.clips = [174, 124, 150, 168, 120, 164].map((len, i) => {
    const c = clip(p.assets[i], playhead)
    c.len = len
    playhead += len
    return c
  })
  p.clips.push({
    ...clip(p.assets[6], 0),
    len: playhead,
    gain: -3,
    fadeOut: { a: playhead - 55, b: playhead },
  })
  p.clips.push(
    { ...clip(undefined, 220), text: '돌로미티의 아침', len: 128 },
    { ...clip(undefined, 575), text: '구름을 지나', len: 104 },
  )
  const sunset = p.clips[5]
  sunset.motion = [
    { frame: 0, x: 0, y: 0, scale: 100, angle: 0, opacity: 100, curve: 'smooth' },
    { frame: sunset.len - 20, x: 0, y: 0, scale: 108, angle: 0, opacity: 100, curve: 'smooth' },
    { frame: sunset.len - 1, x: 0, y: 0, scale: 108, angle: 0, opacity: 0, curve: 'smooth' },
  ]
  for (const c of p.clips.filter((x) => isText(x.lane))) {
    c.motion = [0, 10, c.len - 12, c.len - 1].map((frame, i) => ({
      frame,
      x: 0,
      y: i === 0 ? 39 : 37,
      scale: 100,
      angle: 0,
      opacity: i === 0 || i === 3 ? 0 : 100,
      curve: 'smooth',
    }))
  }
  return p
}
export const actions = {
  track: '트랙 관리',
  captionTrack: '자막 트랙',
  sync: '트랙 동기화',
  splitStereo: '좌우 채널 분리',
  detachAudio: '오디오 분리',
  pairAudio: '영상과 오디오 연결',
  pasteAttributes: '속성 붙여넣기',
  grade: '영상 효과',
  importLook: 'LUT 가져오기',
  saveColorPreset: '색상 프리셋 저장',
  importColorPreset: '색상 프리셋 가져오기',
  deleteColorPreset: '색상 프리셋 삭제',
  applyColorPreset: '색상 프리셋 적용',
  sourceColor: '원본 색 보정',
  captionStyle: '자막 스타일',
  mixer: '믹서',
  transition: '영상 전환',
  fitDuration: '속도로 길이 맞추기',
  speed: '속도 변경',
  hold: '정지 프레임 삽입',
  group: '그룹 만들기',
  ungroup: '그룹 해제',
  move: '선택 이동',
  duplicate: '선택 복제',
  discard: '선택 삭제',
  enabled: '클립 사용',
  cutAll: '동시 분할',
  tag: '클립 색상',
  fade: '오디오 페이드',
  audioCrossfade: '오디오 교차 페이드',
  volume: '음량 키프레임',
  keyframe: '키프레임 설정',
  removeKey: '키프레임 삭제',
  resetMotion: '모션 초기화',
  maskPath: '마스크 경로',
  add: '클립 추가',
  import: '미디어 가져오기',
  change: '속성 편집',
  split: '분할',
  remove: '삭제',
  ripple: '리플 삭제',
  lift: '구간 들어내기',
  lock: '트랙 잠금',
  mute: '트랙 표시 및 음소거',
  rename: '이름 변경',
  marker: '마커 전환',
  editMarkers: '마커 편집',
  addNote: '검토 메모 추가',
  editNote: '검토 메모 수정',
  removeNote: '검토 메모 삭제',
  replyNote: '검토 메모 답글 추가',
  editReply: '답글 수정',
  removeReply: '답글 삭제',
  ratio: '화면 비율',
  clear: '시퀀스 비우기',
  slip: '슬립',
  roll: '롤 편집',
  slide: '슬라이드',
  place: '삽입 또는 덮어쓰기',
  replaceSource: '선택한 컷 원본 교체',
  take: '영상 테이크 교체',
  multicam: '멀티캠 편집',
  flattenCamera: '멀티캠을 일반 컷으로 변환',
  followCameraAudio: '화면에 맞춰 오디오 전환',
  cameraCrossfade: '카메라 녹음 교차 페이드',
  cameraAudio: '멀티캠 오디오 가져오기',
  cameraRoll: '멀티캠 전환점 이동',
  cameraReplace: '멀티캠 컷 교체',
  adjustment: '조정 레이어 추가',
  syncRecording: '외부 녹음 정렬',
  nest: '시퀀스 중첩',
  independentSequence: '시퀀스 독립 사본',
  expandSequence: '시퀀스 펼치기',
  openSequence: '시퀀스 열기',
  closeSequence: '상위 시퀀스로',
  placeSequence: '시퀀스 배치',
  fitSequence: '시퀀스 내용 끝에 맞추기',
  manageSequence: '시퀀스 관리',
}
export type Action =
  | RecordingEdit
  | SequenceEdit
  | FitSequence
  | ManageSequence
  | { type: 'expandSequence'; id: string }
  | AdjustmentEdit
  | CameraEdit
  | CameraRefine
  | FlattenCamera
  | CameraCrossfade
  | CameraAudioEdit
  | FollowCameraEdit
  | TrackEdit
  | CaptionTrackEdit
  | SyncEdit
  | DetachEdit
  | SeparateEdit
  | PairEdit
  | PresetEdit
  | SourceColorEdit
  | PasteAttributes
  | GradeEdit
  | TitleEdit
  | MixerEdit
  | TransitionEdit
  | DurationEdit
  | SpeedEdit
  | HoldEdit
  | BatchEdit
  | VolumeEdit
  | FadeEdit
  | CrossfadeEdit
  | MotionEdit
  | MaskPath
  | ReplaceSource
  | { type: 'take'; id: string; asset: string; a: number; b: number; offset: number }
  | { type: 'add'; clip: Clip }
  | { type: 'import'; assets: Asset[]; clips: Clip[] }
  | { type: 'change'; id: string; patch: Partial<Clip> }
  | { type: 'split'; id: string; frame: number }
  | { type: 'ripple'; a: number; b: number; lanes?: Lane[]; primary?: Lane }
  | { type: 'lift'; a: number; b: number; lanes?: Lane[] }
  | { type: 'remove'; id: string }
  | { type: 'lock' | 'mute'; lane: Lane }
  | NoteEdit
  | MarkerEdit
  | { type: 'marker'; frame: number }
  | { type: 'ratio'; ratio: Project['ratio'] }
  | { type: 'rename'; title: string }
  | { type: 'clear' }
  | { type: 'slip' | 'roll' | 'slide'; id: string; delta: number }
  | { type: 'place'; mode: 'insert' | 'overwrite' | 'add'; clip: Clip; audio?: SourceSound }

function guard(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message)
}
export function validate(p: Project) {
  const looks = new Set(p.looks?.map((l) => l.id))
  checkPresets(p.colorPresets, looks)
  for (const a of p.assets)
    if (a.sourceColor !== undefined) {
      guard(a.kind === 'video' || a.kind === 'image', '영상과 사진만 원본을 보정할 수 있습니다.')
      checkPresets([a.sourceColor], looks)
    }
  validateTimeline(p)
  validateSequences(p, validateTimeline)
  return p
}
function validateTimeline(p: Project) {
  checkNotes(p.notes)
  guard(p.version === 1 && p.id && p.title, '프로젝트 형식을 확인하세요.')
  const available = validateTracks(p)
  checkMixer(p.mixer)
  const lookIds = checkLooks(p)
  const assets = new Map(p.assets.map((a) => [a.id, a]))
  guard(
    assets.size === p.assets.length && new Set(p.clips.map((c) => c.id)).size === p.clips.length,
    '중복된 미디어 또는 클립입니다.',
  )
  const targets = new Set<string>()
  for (const c of p.clips) if (c.exit) targets.add(c.exit.target)
  const last: Partial<Record<Lane, number>> = {}
  for (const c of [...p.clips].sort((a, b) => a.start - b.start)) {
    guard(
      available.has(c.lane) &&
        [c.start, c.len, c.offset].every((n) => Number.isSafeInteger(n) && n >= 0) &&
        c.len > 0,
      '편집 구간을 확인하세요.',
    )
    guard(c.start >= (last[c.lane] || 0), '같은 트랙의 클립과 겹칩니다.')
    last[c.lane] = stop(c)
    guard(
      (c.group === undefined || (typeof c.group === 'string' && c.group.length <= 128)) &&
        (c.disabled === undefined || typeof c.disabled === 'boolean') &&
        (!c.color || ['mint', 'blue', 'pink', 'orange', 'purple'].includes(c.color)),
      '클립 그룹이나 라벨이 올바르지 않습니다.',
    )
    if (c.clock !== undefined) {
      const asset = assets.get(c.asset)
      guard(c.clock && asset && asset.kind !== 'image' && !isText(c.lane), '속도 변경 대상을 확인하세요.')
      checkClock(c, asset.frames)
    }
    guard(
      c.followAudio === undefined || (typeof c.followAudio === 'boolean' && !!c.rig),
      '오디오 전환은 멀티캠에서만 지원합니다.',
    )
    if (c.pinnedMic !== undefined)
      guard(
        typeof c.pinnedMic === 'string' && !!c.pinnedMic && !!c.rig && !c.followAudio,
        '고정 마이크와 멀티캠 설정을 확인하세요.',
      )
    if (c.rig !== undefined) {
      checkAngles(c, assets, c.rig)
      if (c.pinnedMic) {
        const angle = c.rig.find((a) => a.id === c.pinnedMic)
        const mic = assets.get(c.pinnedMic)
        guard(
          angle &&
            angle.id !== c.asset &&
            mic?.hasSound &&
            micSpan(angle, c, c.start + c.len, mic.frames)?.len === c.len,
          '고정 마이크의 녹음 범위를 확인하세요. 1번 마이크로 바꾼 뒤 구간이나 카메라를 수정할 수 있습니다.',
        )
      }
      guard(!c.visual || c.rig.some((a) => sameAngle(a, c.visual!)), '멀티캠 원본을 확인하세요.')
    }
    guard(
      c.blend === undefined || (isVideo(c.lane) && blendModes.includes(c.blend)),
      '혼합 모드는 영상과 조정 레이어에만 지정하세요.',
    )
    guard(validTone(c, isVideo(c.lane)), '색온도·색조·명암은 −100~100, 노출은 −4~4 EV로 영상에만 지정하세요.')
    checkGrade(c, lookIds)
    checkStyle(c)
    validateExit(c)
    checkMotion(c)
    checkVolume(c.volume)
    const audioSettings =
      !!(c.volume || c.audioChannels || c.eq) &&
      (assets.get(c.asset)?.hasSound || c.rig?.some((a) => assets.get(a.id)?.hasSound))
    if (c.volume)
      guard(
        (!!c.sequence || audioSettings) && c.clock?.from !== 0,
        '소리가 있는 클립에만 음량 키프레임을 설정할 수 있습니다.',
      )
    if (c.eq !== undefined)
      guard(
        validEQ(c.eq) && audioSettings && !c.sequence && c.clock?.from !== 0,
        '이퀄라이저 설정과 오디오 원본을 확인하세요.',
      )
    if (c.audioChannels !== undefined)
      guard(channelModes.includes(c.audioChannels) && audioSettings, '채널을 설정할 음향 원본을 선택하세요.')
    checkFade(c.fadeIn)
    checkFade(c.fadeOut)
    if (c.sequence !== undefined) {
      guard(c.adjustment === undefined, '중첩 시퀀스와 조정 레이어는 별개의 클립입니다.')
      checkSequenceClip(p, c)
    } else if (c.adjustment !== undefined) checkLayer(targets, c)
    else if (!isText(c.lane)) {
      const src = assets.get(c.asset)
      guard(
        src &&
          (src.kind === 'image'
            ? c.offset + c.len <= FPS * 86400
            : c.offset + c.len <= (c.clock?.duration ?? src.frames)),
        '원본의 사용 가능한 길이를 벗어납니다.',
      )
      if (c.visual) {
        const replacement = assets.get(c.visual.id)
        guard(
          !isAudio(c.lane) &&
            replacement?.kind === 'video' &&
            validAngle(c.visual, src.frames) &&
            validSpan(c.visual, c.offset, c.len, replacement.frames),
          '교체 영상의 길이를 벗어납니다.',
        )
      }
      guard(
        isAudio(c.lane)
          ? src.kind === 'audio' || (src.kind === 'video' && src.hasSound)
          : src.kind !== 'audio',
        '트랙이 미디어와 맞지 않습니다.',
      )
    } else guard(c.asset === '' && typeof c.text === 'string', '자막 트랙을 확인하세요.')
    guard(
      [c.gain, c.x, c.y, c.angle, c.opacity, c.scale, c.contrast, c.saturation, c.brightness, c.size].every(
        Number.isFinite,
      ) &&
        c.gain <= 12 &&
        c.gain >= -60 &&
        c.scale >= 1,
      '속성 값이 유효하지 않습니다.',
    )
  }
  return p
}
// Transient equivalence classes do not keep project history alive or enter an archive.
// A plain cut retains source timestamps, gain, fades and keyframes. Shortening a
// nearby transition changes the actual pictures, so it must invalidate playback.
const renderGroups = new WeakMap<Project, object>()
// A stricter test is needed for sound: mixer edits change playback but can
// retain the picture stream across a revision, including undo and redo.
const pictureGroups = new WeakMap<Project, object>()
export function samePictures(a: Project, b: Project) {
  return a === b || (pictureGroups.has(a) && pictureGroups.get(a) === pictureGroups.get(b))
}
// Call only where edits are known to leave every rendered picture unchanged.
export function reusePictures(p: Project, q: Project) {
  const group = pictureGroups.get(p) ?? {}
  pictureGroups.set(p, group)
  pictureGroups.set(q, group)
  return q
}
function editsAudio(a: Action) {
  if (a.type === 'change')
    return Object.keys(a.patch).every((k) =>
      ['gain', 'muted', 'audioChannels', 'eq', 'fadeIn', 'fadeOut', 'volume'].includes(k),
    )
  return a.type === 'mixer' || a.type === 'volume' || a.type === 'fade' || a.type === 'audioCrossfade'
}
export function samePlayback(a: Project, b: Project) {
  return a === b || (renderGroups.has(a) && renderGroups.get(a) === renderGroups.get(b))
}
function transitionLayout(p: Project) {
  return p.clips
    .flatMap((c) =>
      c.exit ? [JSON.stringify([c.lane, stop(c), c.exit.kind, c.exit.frames, c.exit.target])] : [],
    )
    .sort()
}
function preservesPlayback(p: Project, q: Project, a: Action) {
  switch (a.type) {
    case 'split':
    case 'cutAll': {
      // A newly cut clip starts with fresh audio filter history.
      if (p.clips.some((c) => activeEQ(c.eq) && c.start < a.frame && stop(c) > a.frame)) return false
      const before = transitionLayout(p),
        after = transitionLayout(q)
      return before.length === after.length && before.every((s, i) => s === after[i])
    }
    case 'import':
      return a.clips.length === 0
    case 'pairAudio':
      return a.mode === 'link'
    case 'rename':
    case 'tag':
    case 'group':
    case 'ungroup':
    case 'marker':
    case 'lock':
    case 'sync':
      return true
    default:
      return false
  }
}
function reusePlayback(p: Project, q: Project) {
  const token = renderGroups.get(p) ?? {}
  renderGroups.set(p, token)
  renderGroups.set(q, token)
  return reusePictures(p, q)
}
export function edit(p: Project, a: Action): Project {
  if (a.type === 'saveColorPreset' || a.type === 'deleteColorPreset' || a.type === 'importColorPreset')
    return reusePlayback(p, changePresets(p, a))
  if (
    a.type === 'addNote' ||
    a.type === 'editNote' ||
    a.type === 'removeNote' ||
    a.type === 'replyNote' ||
    a.type === 'editReply' ||
    a.type === 'removeReply'
  ) {
    const notes = changeNotes(p.notes, a, duration(p))
    return reusePlayback(p, { ...p, notes })
  }
  if (a.type === 'editMarkers') {
    const { markers } = markerBatch(p.markers, duration(p), a)
    return reusePlayback(p, { ...p, markers })
  }
  const q: Project = { ...p, clips: p.clips.slice() }
  function writable(lane: Lane) {
    guard(!p.locks[lane], lane + ' 트랙이 잠겨 있습니다.')
  }
  const find = (key: string) => {
    const c = p.clips.find((x) => x.id === key)
    guard(c, '편집할 클립을 선택하세요.')
    writable(c.lane)
    return c
  }
  const update = (c: Clip, v: Partial<Clip>) => {
    q.clips[q.clips.indexOf(c)] = { ...c, ...v }
  }
  switch (a.type) {
    case 'sync': {
      writable(a.lane)
      const tracks = layout(p)
      const flags = tracks.sync?.[a.lane] ?? defaultSync
      q.tracks = { ...tracks, sync: { ...tracks.sync, [a.lane]: { ...flags, [a.mode]: a.on } } }
      break
    }
    case 'track':
      return validate(changeTracks(p, a))
    case 'captionTrack':
      return validate(switchCaptions(p, a))
    case 'pairAudio':
      q.clips = joinAudio(p, a)
      break
    case 'splitStereo':
    case 'detachAudio': {
      const source = find(a.id)
      const projected = soundingClip(p, source)
      const pair = a.type === 'splitStereo' ? splitTargets(p, projected) : undefined
      const { lane, project } = pair
        ? { lane: pair.left, project: pair.project }
        : audioTarget(p, projected, a.type === 'detachAudio' ? a.lane : undefined)
      const asset = p.assets.find((x) => x.id === projected.asset)!
      const { offset, len, clock, muted, gain, fadeIn, fadeOut, color, disabled } = projected
      const sound = {
        ...clip(asset, source.start, lane),
        offset,
        len,
        clock,
        muted,
        gain,
        audioChannels: source.audioChannels,
        eq: source.eq,
        volume: projected.volume,
        fadeIn,
        fadeOut,
        color,
        disabled,
      }
      if (pair) {
        if (isAudio(source.lane)) update(source, { audioChannels: 'left' })
        else {
          update(source, { muted: true })
          q.clips.push({ ...sound, audioChannels: 'left' })
        }
        q.clips.push({ ...sound, id: id(), lane: pair.right, audioChannels: 'right' })
      } else {
        update(source, { muted: true })
        q.clips.push(sound)
      }
      return reusePictures(p, validate({ ...project, clips: q.clips }))
    }
    case 'sourceColor':
      Object.assign(q, sourceColor(p, a))
      break
    case 'applyColorPreset':
      q.clips = applyPreset(p, a)
      break
    case 'pasteAttributes':
      q.clips = transfer(p, a)
      break
    case 'grade':
    case 'importLook': {
      const c = find(a.id)
      update(c, { grade: grading(q, c, a) })
      break
    }
    case 'captionStyle':
      q.clips = styleClips(p, find(a.id), a)
      break
    case 'mixer': {
      if (a.bus !== 'master') writable(a.bus)
      q.mixer = { ...p.mixer, [a.bus]: { ...flat, ...p.mixer?.[a.bus], ...a.patch } }
      break
    }
    case 'transition': {
      const c = find(a.id)
      update(c, { exit: exitEdit(p, c, a) })
      break
    }
    case 'fitDuration':
    case 'speed': {
      const c = find(a.id)
      const partner = a.linked === false ? undefined : speedPartner(p, c)
      if (!partner && a.linked) throw Error('위치와 길이가 같은 영상과 분리 오디오를 연결하세요.')
      if (partner) writable(partner.lane)
      q.clips = timing(p, c, a)
      if (partner) q.clips = timing(q, partner, { ...a, id: partner.id })
      break
    }
    case 'hold':
      q.clips = timing(p, find(a.id), a)
      break
    case 'move':
    case 'discard':
    case 'cutAll':
    case 'group':
    case 'ungroup':
    case 'duplicate':
    case 'tag':
    case 'enabled':
      q.clips = batch(p, a)
      break
    case 'volume': {
      const c = find(a.id)
      guard(
        (!!c.sequence || soundSource(p, c)?.hasSound) && c.clock?.from !== 0,
        '음향이 있는 클립을 선택하세요.',
      )
      update(c, { volume: volumeEdit(c, a) })
      break
    }
    case 'audioCrossfade': {
      const { left, right, fadeOut, fadeIn } = crossfade(p, a)
      update(left, { fadeOut })
      update(right, { fadeIn })
      break
    }
    case 'fade': {
      const c = find(a.id)
      guard(!!c.sequence || soundSource(p, c)?.hasSound, '음향이 있는 클립을 선택하세요.')
      update(c, setFade(c, a))
      break
    }
    case 'maskPath': {
      const c = find(a.id)
      update(c, applyPath(c, a))
      break
    }
    case 'keyframe':
    case 'removeKey':
    case 'resetMotion': {
      const c = find(a.id)
      update(c, keyEdit(c, a))
      break
    }
    case 'clear':
      p.clips.forEach((c) => writable(c.lane))
      q.clips = []
      q.markers = []
      delete q.notes
      break
    case 'rename':
      q.title = a.title.trim()
      break
    case 'ratio':
      q.ratio = a.ratio
      break
    case 'marker':
      q.markers = p.markers.includes(a.frame)
        ? p.markers.filter((n) => n !== a.frame)
        : [...p.markers, a.frame].sort((a, b) => a - b)
      break
    case 'lock':
      q.locks = { ...p.locks, [a.lane]: !p.locks[a.lane] }
      break
    case 'mute':
      q.muted = { ...p.muted, [a.lane]: !p.muted[a.lane] }
      break
    case 'add':
      writable(a.clip.lane)
      q.clips.push(a.clip)
      break
    case 'import':
      a.clips.forEach((c) => writable(c.lane))
      q.assets = [...p.assets, ...a.assets]
      q.clips.push(...a.clips)
      break
    case 'change': {
      const c = find(a.id)
      guard(!c.motion?.length || !axes.some((k) => k in a.patch), '모션 키프레임으로 값을 지정하세요.')
      if (a.patch.lane) {
        writable(a.patch.lane)
        guard(sameKind(c.lane, a.patch.lane), '같은 종류의 트랙으로 이동하세요.')
      }
      guard(
        !(
          'id' in a.patch ||
          'asset' in a.patch ||
          'clock' in a.patch ||
          'visual' in a.patch ||
          'rig' in a.patch ||
          'pinnedMic' in a.patch ||
          'followAudio' in a.patch ||
          'adjustment' in a.patch ||
          'sequence' in a.patch
        ),
        '클립 ID와 원본은 변경할 수 없습니다.',
      )
      update(c, a.patch)
      break
    }
    case 'remove':
      find(a.id)
      q.clips = q.clips.filter((c) => c.id !== a.id)
      break
    case 'split': {
      const c = find(a.id),
        cut = a.frame - c.start
      guard(cut > 0 && cut < c.len, '클립 내부에 재생 헤드를 놓으세요.')
      update(c, { len: cut })
      q.clips.push({ ...c, id: id(), start: a.frame, offset: c.offset + cut, len: c.len - cut })
      break
    }
    case 'slip': {
      const c = find(a.id)
      update(c, { offset: c.offset + a.delta })
      break
    }
    case 'syncRecording':
      q.clips = alignRecording(p, a)
      break
    case 'expandSequence':
      return validate(expandSequence(p, a.id))
    case 'nest':
    case 'independentSequence':
    case 'openSequence':
    case 'closeSequence':
      return validate(sequenceEdit(p, a))
    case 'manageSequence':
      return reusePlayback(p, validate(manageSequence(p, a).project))
    case 'fitSequence':
      return fitSequence(p, a).project
    case 'placeSequence':
      return edit(p, sequencePlacement(p, a))
    case 'adjustment':
      return validate(addAdjustment(p, a))
    case 'flattenCamera':
      return validate(flattenCamera(p, a))
    case 'followCameraAudio':
      return reusePictures(p, validate(followCameraAudio(p, a).project))
    case 'cameraCrossfade':
      return reusePictures(p, validate(cameraCrossfade(p, a).project))
    case 'cameraAudio':
      return reusePictures(p, validate(cameraAudio(p, a).project))
    case 'cameraRoll':
    case 'cameraReplace':
    case 'multicam':
      q.clips = cutCameras(p, find(a.id), a)
      break
    case 'replaceSource':
      q.clips = replaceSource(p, a)
      break
    case 'take': {
      const c = find(a.id)
      guard(!c.followAudio && !c.pinnedMic, '마이크 전환을 유지하려면 멀티캠을 일반 컷으로 먼저 변환하세요.')
      guard(
        isVideo(c.lane) && a.a >= c.start && a.b <= stop(c) && a.b > a.a,
        '한 영상 클립 안에서 비교할 구간을 선택하세요.',
      )
      const offset = c.offset + a.a - c.start
      if (a.a > c.start) q.clips.push({ ...c, id: id(), len: a.a - c.start })
      if (a.b < stop(c))
        q.clips.push({ ...c, id: id(), start: a.b, offset: c.offset + a.b - c.start, len: stop(c) - a.b })
      update(c, {
        start: a.a,
        offset,
        len: a.b - a.a,
        rig: undefined,
        followAudio: undefined,
        pinnedMic: undefined,
        visual: { id: a.asset, delta: a.offset - offset },
      })
      break
    }
    case 'place': {
      const incoming = a.clip,
        insert = a.mode === 'insert'
      writable(incoming.lane)
      const targets = new Set<Lane>(insert ? followers(p, 'insert') : [])
      targets.add(incoming.lane)
      const placed = [incoming]
      if (a.audio !== undefined) {
        const asset = p.assets.find((x) => x.id === incoming.asset)
        guard(
          asset?.kind === 'video' &&
            asset.hasSound &&
            isVideo(incoming.lane) &&
            (!incoming.clock ||
              (incoming.clock.from > 0 &&
                incoming.clock.from === incoming.clock.to &&
                !incoming.clock.reverse)) &&
            !incoming.group,
          '소리가 있는 원본 영상을 영상 트랙에 배치하세요.',
        )
        if (a.audio === 'off') placed[0] = { ...incoming, muted: true }
        else {
          guard(
            isAudio(a.audio) && layout(p).order.includes(a.audio),
            '소리를 넣을 오디오 트랙을 확인하세요.',
          )
          writable(a.audio)
          targets.add(a.audio)
          const group = id()
          placed[0] = { ...incoming, muted: true, group }
          placed.push({
            ...clip(asset, incoming.start, a.audio),
            group,
            offset: incoming.offset,
            len: incoming.len,
            ...(incoming.clock ? { clock: incoming.clock } : {}),
          })
        }
      }
      if (a.mode === 'add') {
        q.clips.push(...placed)
        break
      }
      // Split or shift each destination and sync follower exactly once.
      q.clips = placed
      for (const c of p.clips) {
        if (!targets.has(c.lane) || stop(c) <= incoming.start) {
          q.clips.push(c)
          continue
        }
        if (insert && c.start >= incoming.start) {
          q.clips.push({ ...c, start: c.start + incoming.len })
          continue
        }
        if (!insert && c.start >= stop(incoming)) {
          q.clips.push(c)
          continue
        }
        if (c.start < incoming.start) q.clips.push({ ...c, len: incoming.start - c.start })
        const cut = insert ? incoming.start : stop(incoming)
        if (stop(c) > cut)
          q.clips.push({
            ...c,
            id: id(),
            start: stop(incoming),
            len: stop(c) - cut,
            offset: c.offset + cut - c.start,
          })
      }
      break
    }
    case 'slide': {
      const c = find(a.id),
        left = p.clips.find((x) => x.lane === c.lane && stop(x) === c.start),
        right = p.clips.find((x) => x.lane === c.lane && x.start === stop(c))
      guard(left && right, '앞뒤로 연결된 클립이 필요합니다.')
      update(left, { len: left.len + a.delta })
      update(c, { start: c.start + a.delta })
      update(right, {
        start: right.start + a.delta,
        len: right.len - a.delta,
        offset: right.offset + a.delta,
      })
      break
    }
    case 'roll': {
      const l = find(a.id),
        r = p.clips.find((c) => c.lane === l.lane && c.start === stop(l))
      guard(r, '바로 뒤에 붙은 클립이 필요합니다.')
      update(l, { len: l.len + a.delta })
      update(r, { start: r.start + a.delta, len: r.len - a.delta, offset: r.offset + a.delta })
      break
    }
    case 'lift':
    case 'ripple': {
      const d = a.b - a.a,
        ripple = a.type === 'ripple'
      guard(
        Number.isSafeInteger(a.a) && Number.isSafeInteger(a.b) && d > 0 && a.a >= 0 && a.b <= duration(p),
        '편집할 인·아웃 구간을 확인하세요.',
      )
      const primary = a.type === 'ripple' ? a.primary : undefined
      if (primary !== undefined) {
        guard(!a.lanes && rows(layout(p)).includes(primary), '직접 편집할 트랙을 확인하세요.')
        writable(primary)
      }
      const selected = a.lanes && new Set(a.lanes)
      if (selected) {
        guard(selected.size > 0 && selected.size === a.lanes!.length, '대상 트랙을 중복 없이 선택하세요.')
        const available = new Set(rows(layout(p)))
        for (const lane of selected) {
          guard(available.has(lane), lane + ' 트랙이 없습니다.')
          writable(lane)
        }
      }
      const targets = selected ?? (ripple ? new Set(followers(p, 'ripple', primary)) : undefined)
      q.clips = []
      let changed = false
      for (const c of p.clips) {
        if (
          stop(c) <= a.a ||
          p.locks[c.lane] ||
          (targets && !targets.has(c.lane)) ||
          (!ripple && c.start >= a.b)
        ) {
          q.clips.push(c)
          continue
        }
        changed = true
        if (c.start >= a.b) {
          q.clips.push({ ...c, start: c.start - d })
          continue
        }
        if (c.start < a.a) q.clips.push({ ...c, len: a.a - c.start })
        if (stop(c) > a.b)
          q.clips.push({
            ...c,
            id: c.start < a.a ? id() : c.id,
            offset: c.offset + a.b - c.start,
            start: ripple ? a.a : a.b,
            len: stop(c) - a.b,
          })
      }
      // Sequence-wide ripple has always carried the sequence markers with the edit.
      // A track-scoped edit leaves them anchored to the other lanes.
      if (ripple && !selected && p.notes) q.notes = rippleNotes(p.notes, a.a, a.b)
      if (ripple && !selected)
        q.markers = p.markers.filter((f) => f < a.a || f >= a.b).map((f) => (f >= a.b ? f - d : f))
      if (selected || !ripple || p.tracks?.sync)
        guard(changed, '대상 트랙에서 편집할 클립을 찾지 못했습니다.')
      break
    }
  }
  if (
    q.tracks &&
    !q.tracks.order.includes('V2') &&
    (q.clips.some((c) => c.lane === 'V2') ||
      q.mixer?.V2 ||
      q.locks.V2 !== undefined ||
      q.muted.V2 !== undefined)
  )
    q.tracks = { ...q.tracks, order: ['V2', ...q.tracks.order] }
  normalizeExits(q)
  validate(q)
  if (editsAudio(a)) return reusePictures(p, q)
  return preservesPlayback(p, q, a) ? reusePlayback(p, q) : q
}

export function endOfLane(p: Project, lane: Lane) {
  return p.clips.reduce((v, c) => (c.lane === lane ? Math.max(v, stop(c)) : v), 0)
}
export function fitAspect(ratio: Project['ratio'], size = 1080): [number, number] {
  const wide = Math.round((size * 16) / 9 / 2) * 2
  return ratio === '16:9' ? [wide, size] : ratio === '9:16' ? [size, wide] : [size, size]
}
export function selectVideo(p: Project, f: number) {
  for (const lane of layout(p).order) {
    if (!isVideo(lane) || p.locks[lane] || p.muted[lane]) continue
    const found = p.clips.find((c) => c.lane === lane && !c.disabled && !c.adjustment && at(c, f))
    if (found) return found
  }
}

export function rippleTrim(p: Project, selected: Clip | undefined, head: number, side: 'left' | 'right') {
  const c = selected && at(selected, head) ? selected : selectVideo(p, head)
  if (!c || head <= c.start || head >= stop(c)) throw Error('트림할 클립 안에 재생 헤드를 놓으세요.')
  if (p.locks[c.lane]) throw Error(c.lane + ' 트랙이 잠겨 있습니다.')
  return {
    type: 'ripple' as const,
    primary: c.lane,
    a: side === 'left' ? c.start : head,
    b: side === 'left' ? head : stop(c),
  }
}
