import { jumpFrame, markRange } from './navigate.ts'
import { ReferenceView, useReference } from './reference.tsx'
import type { ScopeMode, ScopeReading } from './scope-types.ts'
import {
  CameraAudio,
  Overlay,
  SelectionPanel,
  Shortcuts,
  ProjectMenu,
  ExpandDialog,
  IndependentDialog,
  NestDialog,
  MixerPanel,
  AssetModal,
  RelinkDialog,
  CaptionReview,
  ExportDialog,
  QueuePanel,
  DuckPanel,
  ProxyManager,
  PeakPanel,
  TrackPanel,
  GapPanel,
  MontagePanel,
  MarkerList,
  ZonePanel,
  AttributeDialog,
  Exchange,
  Speech,
  Versions,
  Multicam,
  ColorPresetDialog,
  MatchColorDialog,
  BalanceDialog,
  MaskTracker,
  PolygonPanel,
  SequencePath,
  SequenceSource,
  SequenceCatalog,
  SequenceUses,
  RecordingDialog,
  DeliveryReview,
  FrameNotes,
  Takes,
  Assistant,
} from './panels.tsx'
import type { Receipt, Result as ReviewResult } from './delivery-review.tsx'
import { QueueButton } from './queue-button.tsx'
import { renders } from './render-queue.ts'
import { PlaybackHealth, playbackReport } from './playback-health.tsx'
import { LocateFixed } from 'lucide-react'
import { sequenceUsagePage } from './sequence-uses.ts'
import { matchSource, sourceUses, type Match } from './match.ts'
import { isAudio, isVideo, layout, followers, captionTarget, textRows } from './tracks.ts'
import { outputTiming } from './output-rates.ts'
import { checkEditions, editions } from './delivery-settings.ts'
import { Meter } from './meter.tsx'

import { studio } from './studio.ts'
import peaks from './peaks.json'
import { SlidersVertical, Scan, Grid3X3 } from 'lucide-react'
import { clones, members, type TrackSelection } from './selection.ts'

import type { Transport } from './commands.ts'
import { axes, pose } from './motion.ts'
import { preloadProxies, useProxies } from './proxy.tsx'
import type { Placement } from './fit-source.ts'
import type { SourceSound } from './model.ts'
import type { Span } from './source.tsx'
import { rippleTrim } from './model.ts'
import { Command } from 'lucide-react'
import { openings } from './vertical.ts'
import { SequenceBack } from './sequences-ui.tsx'
import { cameraRun } from './multicam.ts'
import type { Take } from './takes.tsx'
import { Pairing } from './pairing.tsx'
import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpFromLine,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  Keyboard,
  Maximize2,
  Menu,
  Monitor,
  PanelLeft,
  PanelRight,
  Pause,
  Play,
  Redo2,
  Repeat2,
  SkipBack,
  SkipForward,
  Undo2,
  Upload,
} from 'lucide-react'
import {
  id as newId,
  type Action,
  at,
  blank,
  clamp,
  clip,
  duration,
  edit,
  endOfLane,
  fitAspect,
  FPS,
  parseTc,
  samePlayback,
  selectVideo,
  stop,
  tc,
  type Clip,
  type Asset,
  type Lane,
  type Project,
} from './model.ts'
import { SaveStatus, SaveWarning } from './save-status.tsx'
import { Session, restore, initial, savedProject, MissingMedia, startSeparate } from './store.ts'
import { backup, unpack, download } from './archive.ts'
import type { Sources } from './media.ts'
import { probe } from './probe.ts'
import { Monitor as Player } from './playback.ts'
import { Inspector } from './inspector.tsx'
import { Library } from './library.tsx'
import { Timeline } from './timeline.tsx'
import { Icon, Modal } from './ui.tsx'
import '@fontsource-variable/pretendard'
import './styles.css'

const root = createRoot(document.getElementById('root')!)
const engine = new Player()
function start(session: Session) {
  // Start the shared module request while React builds the first timeline.
  // The actual decoder still reports loading failures when opening the asset.
  if (session.state.project.clips.some((c) => !c.disabled && (c.asset || c.sequence)))
    void import('./codecs.ts').catch(() => {})
  engine.bank.files = session.files
  root.render(<App s={session} />)
}
restore(preloadProxies)
  .then(({ files, ...s }) => start(new Session(s, files)))
  .catch((error) => root.render(<Startup error={error} />))
function Startup({ error }: { error: unknown }) {
  const [find, show] = useState(error instanceof MissingMedia)
  const [notice, warn] = useState('')
  const [busy, starting] = useState(false)
  const request = error instanceof MissingMedia ? error : undefined
  async function skip() {
    if (!request || busy) return
    starting(true)
    try {
      await startSeparate(request)
      location.reload()
    } catch (err) {
      warn(err instanceof Error ? err.message : String(err))
      starting(false)
    }
  }
  return (
    <div className="startup">
      {find && request ? (
        <RelinkDialog request={request} close={() => show(false)} resume={() => location.reload()} />
      ) : (
        <section>
          <div className="brand">
            <img src="/logo.svg" alt="" />
            Framecut
          </div>
          <h2>{request ? request.title : '프로젝트를 열지 못했습니다'}</h2>
          <p>
            {request
              ? '저장된 원본 ' +
                request.missing.length +
                '개를 찾을 수 없습니다. 새 프로젝트로 계속해도 이 편집본은 최근 프로젝트에 남습니다.'
              : error instanceof Error
                ? error.message
                : String(error)}
          </p>
          {notice && <p role="alert">{notice}</p>}
          <div className="startup-actions">
            {request && (
              <button className="primary" disabled={busy} onClick={() => show(true)}>
                원본 찾기
              </button>
            )}
            {request && (
              <button disabled={busy} onClick={skip}>
                새 프로젝트로 계속
              </button>
            )}
            <button disabled={busy} onClick={() => location.reload()}>
              다시 시도
            </button>
          </div>
        </section>
      )}
    </div>
  )
}
function App({ s }: { s: Session }) {
  const [, force] = useState(0)
  const refresh = () => force((x) => x + 1)
  const [direct, setDirect] = useState(false),
    [guides, setGuides] = useState(false)
  function toggleDirect() {
    pause()
    if (!direct && item && !at(item, s.state.head)) seek(item.start)
    if (
      !direct &&
      (!item ||
        s.picked.length !== 1 ||
        isAudio(item.lane) ||
        project.locks[item.lane] ||
        item.disabled ||
        project.muted[item.lane])
    ) {
      message('잠기지 않은 영상, 사진 또는 자막 하나를 선택하세요.')
      return
    }
    if (!direct) comparison.close()
    setDirect(!direct)
  }
  const [temp, setTemp] = useState<Project>()
  const { project, selection, revision } = s.state
  const p = temp || project
  const head = s.state.head
  const counter = useRef<HTMLButtonElement>(null),
    follow = useRef<(f: number) => void>(() => {})
  const [speed, setSpeed] = useState(0)
  const playing = speed !== 0
  const [range, setRange] = useState<{ a?: number; b?: number }>({})
  const zoomControl = useRef<{ value: number; set: (n: number) => void }>({ value: 1, set: () => {} })
  const setZoom = (n: number) => zoomControl.current.set(n)
  const [repeat, setRepeat] = useState(false),
    [snap, setSnap] = useState(true)
  const [title, setTitle] = useState(false),
    [editingHead, setEditingHead] = useState(false)
  const [toast, setToast] = useState(''),
    [busy, setBusy] = useState(''),
    [modal, setModal] = useState('')
  const [projectRequest, setProjectRequest] = useState<Extract<Transport, { type: 'prepare_project' }>>()
  const clipboard = useRef<{ project: string; clips: Clip[] } | null>(null)
  const scanning = useRef<AbortController | null>(null)
  const archiveFile = useRef<HTMLInputElement>(null)
  const [take, setTake] = useState<Take>()
  const marks = useRef(new Map<string, Span>())
  const [sourceView, setSourceView] = useState<{ asset: Asset; match?: Match; colorFrame?: number }>()
  const sample = sourceView?.asset
  function setSample(asset?: Asset, match?: Match) {
    setSourceView(asset ? { asset, match } : undefined)
  }
  function reveal(frame = s.state.head, clipId?: string) {
    const { asset, match } = matchSource(s.state.project, frame, s.state.selection, clipId)
    pause()
    setSample(asset, match)
    return { awaitingSelection: true, ...match }
  }
  function matchFrame() {
    try {
      reveal()
    } catch (err) {
      message(err)
    }
  }
  const [proof, setProof] = useState<{ id: number; frame: number }>()
  const [output, setOutput] = useState<Extract<Transport, { type: 'prepare_export' }>>()
  const [size, setSize] = useState(1080)
  const progress = useRef<number | undefined>(undefined)
  const [side, setSide] = useState<'chat' | { id?: string }>()
  const assist = side === 'chat'
  const noteRequest = typeof side === 'object' ? side : undefined
  function setAssist(value: boolean) {
    setSide(value ? 'chat' : undefined)
  }
  function openNotes(id?: string) {
    if (id) {
      const n = s.state.project.notes?.find((x) => x.id === id)
      if (!n) return
      seek(n.frame)
    } else pause()
    if (innerWidth <= 950) setLeft(false)
    setSide({ id })
    setRight(true)
  }
  function toggleAssistant() {
    pause()
    if (innerWidth <= 950) setLeft(false)
    setAssist(!assist)
    setRight(true)
  }
  const [receipt, setReceipt] = useState<Receipt>()
  const [review, setReview] = useState<{ id: string; revision: number; result: ReviewResult }>()
  const [scopes, setScopes] = useState<ScopeMode | 'off'>('off')
  const scopeReading = useRef<ScopeReading | null>(null)
  function showScopes(next: ScopeMode | 'off') {
    if (next !== scopes) scopeReading.current = null
    if (next !== 'off') {
      if (innerWidth <= 950) setRight(false)
      setLeft(true)
    }
    setScopes(next)
  }
  const [bypassFor, bypass] = useState<string>()
  const showColor = bypassFor !== project.id
  function changeColor(on: boolean) {
    if (on === showColor) return
    pause()
    bypass(on ? undefined : project.id)
  }
  const [previewRate, setPreviewRate] = useState<30 | 60>(30)
  function changeRate(n: 30 | 60) {
    if (previewRate === n) return
    pause()
    setPreviewRate(n)
    message('미리보기 ' + n + 'fps · 편집 기준 30fps')
  }
  const [quality, setQuality] = useState(720),
    [left, setLeft] = useState(innerWidth > 950),
    [right, setRight] = useState(innerWidth > 950)
  const [tlHeight, setTlHeight] = useState<number>()
  const [dropping, setDropping] = useState<'' | 'media' | 'timeline'>('')
  const stage = useRef<HTMLDivElement>(null),
    file = useRef<HTMLInputElement>(null),
    messageTimer = useRef(0)
  const total = duration(p)
  const region =
    range.a !== undefined && range.b !== undefined && range.b > range.a && range.b <= total
      ? { a: range.a, b: range.b }
      : undefined
  const [width, height] = fitAspect(p.ratio, quality)
  const proxies = useProxies(
    engine,
    project.assets,
    () => {
      pause()
      engine.seek(s.state.project, s.state.head)
    },
    message,
    previewRate,
  )
  useEffect(() => engine.previewCache.keep(project, quality, previewRate), [project, quality, previewRate])
  function preparePreview(clear = false) {
    if (!clear && !region) throw Error('I와 O로 미리 그릴 구간을 지정하세요.')
    if (!clear && !showColor) throw Error('미리보기 색 보정을 켜고 다시 시도하세요.')
    pause()
    if (clear) {
      engine.previewCache.clear()
      return
    }
    engine.previewCache.render(project, s.files, region, quality, previewRate)
    message('구간 렌더를 시작했습니다. 미리보기의 재생 상태에서 진행률을 확인하세요.')
  }
  function previewAction(clear = false) {
    try {
      preparePreview(clear)
    } catch (e) {
      message(e)
    }
  }
  const item = p.clips.find((c) => c.id === selection)
  function message(m: unknown) {
    setToast(m instanceof Error ? m.message : String(m))
    window.clearTimeout(messageTimer.current)
    messageTimer.current = window.setTimeout(() => setToast(''), 3300)
  }
  function sync() {
    refresh()
  }
  s.notify = sync
  engine.onTick = (f) => {
    s.setView(f)
    if (counter.current) counter.current.textContent = tc(f)
    follow.current(f)
  }
  engine.onError = message
  engine.onEnd = () => {
    engine.previewCache.hold(false)
    renders.preview(false)
    setSpeed(0)
  }
  useEffect(() => {
    if (engine.running) startPlayback(s.state.project, engine.reviewSpeed ?? 1)
  }, [repeat, repeat ? range.a : undefined, repeat ? range.b : undefined])
  useEffect(() => {
    marks.current.clear()
    engine.bank.colors?.dispose()
    engine.bank.colors = undefined
    engine.bank.stills.evict(0)
  }, [project.id])
  const currentSequence = project.focus?.path.at(-1)?.seq
  const noteDraft = useRef<import('./notes-panel.tsx').DraftNote | undefined>(undefined)
  const noteScope = JSON.stringify([project.id, currentSequence])
  const comparison = useReference(engine, total ? noteScope + p.ratio : '', () => setDirect(false), message)
  useEffect(() => {
    setRange({})
    setRepeat(false)
    setDirect(false)
  }, [currentSequence])
  useEffect(() => engine.bank.retain(project.assets), [project.assets])
  useEffect(() => {
    if (bypassFor && showColor) bypass(undefined)
    engine.bank.bypassColor = !showColor
    if (!engine.running) engine.seek(p, s.state.head)
  }, [p, quality, showColor])
  useEffect(() => {
    const hide = () => {
      engine.releasePaused()
      pause()
    }
    window.addEventListener('pagehide', hide)
    return () => window.removeEventListener('pagehide', hide)
  }, [])
  function pause() {
    engine.pause(s.state.project, s.state.head)
    engine.previewCache.hold(false)
    renders.preview(false)
    setSpeed(0)
  }
  function seek(f: number, step: 1 | -1 | 0 = 0) {
    pause()
    const n = clamp(Math.round(f), 0, duration(s.state.project))
    s.setView(n)
    refresh()
    engine.seek(s.state.project, n, step)
  }
  function play() {
    if (playing || !total) {
      pause()
      return
    }
    startPlayback(project)
  }
  function scan(direction: -1 | 1) {
    const now = engine.running ? (engine.reviewSpeed ?? 1) : 0
    if (now === direction * 4) return
    const next = Math.sign(now) === direction ? Math.min(4, Math.abs(now) * 2) : 1
    startPlayback(s.state.project, (next * direction) as 1 | import('./shuttle.ts').ReviewSpeed)
  }
  function startPlayback(doc: Project, speed: 1 | import('./shuttle.ts').ReviewSpeed = 1) {
    const limit = duration(doc)
    const end = repeat && range.b !== undefined ? Math.min(range.b, limit) : limit
    const start = repeat ? (range.a ?? 0) : 0
    if (start >= end) {
      pause()
      message('재생 구간을 확인하세요.')
      return
    }
    if (speed !== 1) {
      const n = s.state.head
      const from = n < start || n >= end || (speed < 0 && n === start) ? (speed < 0 ? end - 1 : start) : n
      engine.previewCache.hold(true)
      renders.preview(true)
      setSpeed(speed)
      void engine.shuttle(doc, from, { a: start, b: end }, speed, repeat)
      return
    }
    if (engine.running && engine.revise(doc, repeat ? { a: start, b: end } : undefined)) return
    const current = s.state.head
    const f = current >= end || current < start ? start : current
    engine.previewCache.hold(true)
    renders.preview(true)
    setSpeed(1)
    void engine.play(doc, f, end, repeat ? start : undefined, previewRate)
  }
  function select(sel: string) {
    s.setView(s.state.head, sel)
    refresh()
  }
  function continuePlayback(before: Project, next: Project) {
    if (!engine.running) return false
    if (samePlayback(before, next)) return true
    if (before.id !== next.id || before.assets !== next.assets || before.ratio !== next.ratio) return false
    if (repeat && (range.b === undefined ? duration(before) !== duration(next) : range.b > duration(next)))
      return false
    return engine.revise(next, repeat ? { a: range.a ?? 0, b: range.b ?? duration(next) } : undefined)
  }
  function act(a: Action, sel?: string, f?: number, files?: Sources) {
    try {
      const before = s.state.project
      const next = edit(before, a)
      if (a.type === 'openSequence' || a.type === 'closeSequence') {
        pause()
        setAssist(false)
      }
      if (a.type === 'nest' || a.type === 'placeSequence') {
        const created =
          a.type === 'placeSequence'
            ? next.clips.find((c) => c.sequence === a.sequence && c.start === a.frame && c.lane === a.lane)!
            : next.clips.at(-1)!
        sel = created.id
        if (!at(created, s.state.head)) f = created.start
        setAssist(false)
        setRight(true)
        if (innerWidth <= 950) setLeft(false)
      }
      const keep = continuePlayback(before, next)
      if (!keep) pause()
      setTemp(undefined)
      if ((keep && a.type === 'split') || a.type === 'detachAudio' || a.type === 'splitStereo')
        sel = next.clips.at(-1)?.id
      if (a.type === 'flattenCamera') {
        const sound = next.clips[before.clips.length]
        message(
          '일반 컷으로 바꿨습니다.' +
            (sound
              ? (before.clips.find((x) => x.id === a.id)?.followAudio
                  ? ' 컷별 마이크는 '
                  : ' 고정 마이크는 ') +
                sound.lane +
                '에 있습니다.'
              : ''),
        )
      }
      if (a.type === 'followCameraAudio')
        message(
          a.on
            ? '화면에 맞춰 각 카메라의 녹음을 재생합니다.'
            : (a.camera ?? 1) + '번 카메라의 녹음을 유지합니다.',
        )
      if (a.type === 'cameraAudio' || a.type === 'cameraCrossfade') {
        const sounds = next.clips.slice(before.clips.length)
        const first = sounds.find((x) => !x.muted) ?? sounds[0]
        sel = first.id
        message(
          a.type === 'cameraCrossfade'
            ? sounds.length - 1 + '곳에 마이크 교차 페이드를 적용했습니다.'
            : sounds.map((x) => x.lane).join(' · ') + '에 카메라 소리를 가져왔습니다.',
        )
        requestAnimationFrame(() =>
          document
            .querySelector('[data-lane="' + first.lane + '"]')
            ?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
        )
      }
      if (a.type === 'pairAudio') {
        sel = a.mode === 'move' ? a.audioId : a.id
        if (a.mode === 'merge') message('편집한 음량과 페이드를 영상에 합쳤습니다.')
      }
      if (a.type === 'detachAudio' || a.type === 'splitStereo') {
        const lane = next.clips.at(-1)!.lane
        if (a.type === 'splitStereo') message('좌우 소리를 두 트랙으로 분리했습니다. 합친 음량을 확인하세요.')
        else message(lane + '에 소리를 분리하고 영상의 내장 소리를 껐습니다.')
        requestAnimationFrame(() =>
          document
            .querySelector('[data-lane="' + lane + '"]')
            ?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
        )
      }
      if (a.type === 'expandSequence') {
        const i = before.clips.findIndex((c) => c.id === a.id)
        const pieces = next.clips.slice(i, i + next.clips.length - before.clips.length + 1)
        const selected = pieces.find((x) => at(x, s.state.head)) ?? pieces[0]
        sel = selected.id
        if (!at(selected, s.state.head)) f = selected.start
        message(pieces.length + '개 클립으로 펼쳤습니다.')
      }
      if (a.type === 'adjustment') sel = next.clips.at(-1)?.id
      s.commit(next, sel, keep ? s.state.head : f, files)
      return true
    } catch (e) {
      message(e)
      return false
    }
  }
  function patch(part: Partial<Clip>, transient = false) {
    if (!item) return
    const animated = item.motion?.length && axes.some((k) => k in part)
    const a: Action = animated
      ? { type: 'keyframe', id: item.id, frame: s.state.head, patch: part }
      : { type: 'change', id: item.id, patch: part }
    if (transient) {
      pause()
      try {
        setTemp(edit(project, a))
      } catch (e) {
        message(e)
      }
    } else {
      const original = project.clips.find((c) => c.id === item.id)!
      const value = animated ? { ...original, ...pose(original, s.state.head) } : original
      if (Object.entries(part).every(([k, v]) => value[k as keyof Clip] === v)) {
        setTemp(undefined)
        return
      }
      act(a)
    }
  }
  function history(back: boolean) {
    const target = (back ? s.past : s.future).at(-1)
    if (!target) return
    const keep = continuePlayback(s.state.project, target.project)
    if (!keep) {
      pause()
      // Keep usable timeline marks while auditioning a different take.
      // Switching a project or nested sequence always clears its local range.
      if (
        !region ||
        target.project.id !== project.id ||
        target.project.focus?.path.at(-1)?.seq !== currentSequence ||
        region.b > duration(target.project)
      )
        setRange({})
    }
    setTemp(undefined)
    void s.history(back, keep).catch(message)
  }
  function split(key?: string, f = s.state.head) {
    if (!key && s.picked.length > 1) {
      act({ type: 'cutAll', ids: s.picked, frame: f })
      return
    }
    const c = key
      ? project.clips.find((x) => x.id === key)
      : item && at(item, f)
        ? item
        : selectVideo(project, f)
    if (!c) {
      message('분할할 클립에 재생 헤드를 놓으세요.')
      return
    }
    act({ type: 'split', id: c.id, frame: f }, c.id, f)
  }
  function zone(ripple = false) {
    if (!region) {
      message('I와 O로 편집할 구간을 먼저 지정하세요.')
      return
    }
    open(ripple ? 'extract' : 'lift')
  }
  function rippleEdge(side: 'left' | 'right') {
    try {
      const change = rippleTrim(project, item, s.state.head, side)
      if (act(change, undefined, change.a)) setRange({})
    } catch (e) {
      message(e)
    }
  }
  function remove(ripple: boolean) {
    if (ripple && range.a !== undefined && range.b !== undefined) {
      if (act({ type: 'ripple', a: range.a, b: range.b }, '', range.a)) setRange({})
      return
    }
    if (s.picked.length > 1) {
      if (!ripple) act({ type: 'discard', ids: s.picked }, '')
      else message('여러 클립을 리플 삭제하려면 I와 O로 구간을 지정하세요.')
      return
    }
    if (item && !project.locks[item.lane]) {
      if (ripple) act({ type: 'ripple', primary: item.lane, a: item.start, b: stop(item) }, '', item.start)
      else act({ type: 'remove', id: item.id }, '')
    } else message('잠기지 않은 클립을 선택하세요.')
  }
  function duplicate() {
    if (!s.picked.length) return
    const before = project.clips.length
    try {
      const next = edit(project, { type: 'duplicate', ids: s.picked })
      pasteSelection(next, next.clips.slice(before))
    } catch (e) {
      message(e)
    }
  }
  function pasteSelection(next: Project, added: Clip[]) {
    pause()
    setTemp(undefined)
    const ids = added.map((c) => c.id)
    s.commit(next, ids[0], Math.min(...added.map((c) => c.start)), {}, true, ids)
  }
  function copySelected(cut: boolean) {
    if (!s.picked.length) return
    const clips = members(project, s.picked)
    if (cut && !act({ type: 'discard', ids: s.picked }, '')) return
    clipboard.current = { project: project.id, clips }
    message(clips.length + '개 클립을 ' + (cut ? '잘라냈습니다.' : '복사했습니다.'))
  }
  function pasteAttributes() {
    const saved = clipboard.current
    if (!saved || saved.project !== project.id || saved.clips.length !== 1)
      return message('먼저 클립 하나를 복사하세요. ⌘ 또는 Ctrl과 C를 누릅니다.')
    if (!s.picked.some((id) => id !== saved.clips[0].id))
      return message('속성을 받을 다른 클립을 선택하세요.')
    open('pasteAttributes')
  }
  function paste() {
    const saved = clipboard.current
    if (!saved || saved.project !== project.id) return message('현재 프로젝트에서 먼저 클립을 복사하세요.')
    const clips = clones(saved.clips, s.state.head)
    try {
      pasteSelection(edit(project, { type: 'import', assets: [], clips }), clips)
    } catch (e) {
      message(e)
    }
  }
  function pick(keys: string[] | TrackSelection) {
    const frame = s.pick(keys)
    refresh()
    return frame
  }
  function group(undo = false) {
    if (s.picked.length) act({ type: undo ? 'ungroup' : 'group', ids: s.picked })
  }
  function cutAll() {
    const ids = project.clips
      .filter((c) => !project.locks[c.lane] && at(c, s.state.head) && c.start < s.state.head)
      .map((c) => c.id)
    if (!ids.length) return message('분할할 클립 안에 재생 헤드를 놓으세요.')
    act({ type: 'cutAll', ids, frame: s.state.head })
  }
  function nudge(delta: number, rows = 0) {
    if (s.picked.length && act({ type: 'move', ids: s.picked, delta, rows }) && rows) {
      requestAnimationFrame(() =>
        document.querySelector('.clip.selected')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
      )
    }
  }
  function adjustment() {
    if (!total) return message('먼저 보정할 영상을 배치하세요.')
    const { a, b } = region ?? { a: 0, b: total }
    const f = s.state.head
    if (act({ type: 'adjustment', a, b }, undefined, f >= a && f < b ? f : a)) {
      if (innerWidth <= 950) setLeft(false)
      setRight(true)
      setAssist(false)
      requestAnimationFrame(() =>
        document.querySelector('.clip.selected')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
      )
    }
  }
  function addText(template?: string) {
    const span = range.a !== undefined && range.b !== undefined && range.b > range.a
    const c = clip(undefined, span ? range.a! : s.state.head, captionTarget(project))
    if (span) c.len = range.b! - c.start
    else if (total > c.start) c.len = Math.min(c.len, total - c.start)
    if (template) {
      c.text = template
      c.y = template === '나의 여행' ? 0 : 32
      c.size = template === '나의 여행' ? 100 : 62
    }
    if (act({ type: 'add', clip: c }, c.id, c.start)) {
      setRange({})
      if (innerWidth <= 950) setLeft(false)
      setRight(true)
      setAssist(false)
      requestAnimationFrame(() => {
        const box = document.querySelector('textarea')
        box?.focus()
        box?.select()
      })
    }
  }
  function place(
    asset: Asset,
    mode: 'insert' | 'overwrite' | 'add',
    span: Span,
    lane: Lane,
    audio?: SourceSound,
    atHead = false,
    fitted?: Placement,
  ) {
    const target =
      mode === 'add' && !atHead
        ? Math.max(endOfLane(project, lane), isAudio(audio) ? endOfLane(project, audio) : 0)
        : s.state.head
    const c = { ...clip(asset, target, lane), offset: span.a, len: span.b - span.a, ...fitted }
    if (act({ type: 'place', clip: c, mode, audio }, c.id, c.start)) setSample(undefined)
  }
  function insert(asset: Asset, lane: Lane = asset.kind === 'audio' ? 'A1' : 'V1', f?: number) {
    const c = clip(asset, f ?? endOfLane(project, lane), lane)
    if (act({ type: 'add', clip: c }, c.id, c.start)) setSample(undefined)
  }
  function loadCaptions() {
    return import('./captions.ts').catch(() => {
      throw Error('자막 파일 도구를 불러오지 못했습니다. 연결을 확인하고 다시 시도하세요.')
    })
  }
  async function importText(f: File) {
    try {
      if (f.size > 5 * 1024 * 1024) throw Error('자막 파일은 5MB까지 지원합니다.')
      const { parseCaptions } = await loadCaptions()
      const clips = parseCaptions(await f.text(), captionTarget(project))
      if (s.state.project !== project)
        throw Error('자막을 읽는 동안 프로젝트가 변경되었습니다. 다시 열어 주세요.')
      if (act({ type: 'import', assets: [], clips }, clips[0].id, clips[0].start)) {
        message(clips.length + '개 자막을 추가했습니다.')
        if (innerWidth <= 950) setLeft(false)
      }
    } catch (e) {
      message(e)
    }
  }
  async function exportText(format: 'vtt' | 'srt') {
    try {
      const { serializeCaptions } = await loadCaptions()
      if (s.state.project !== project) throw Error('내보내기 전에 프로젝트가 변경됐습니다. 다시 시도하세요.')
      download(
        new Blob([serializeCaptions(project.clips, format, captionTarget(project))], {
          type: 'text/plain;charset=utf-8',
        }),
        project.title +
          (textRows(layout(project)).length > 1 ? '.' + captionTarget(project) : '') +
          '.' +
          format,
      )
    } catch (e) {
      message(e)
    }
  }
  function chooseFiles(mediaOnly = false) {
    const input = file.current
    if (!input) return
    input.dataset.target = mediaOnly ? 'media' : 'timeline'
    input.accept =
      'video/*,audio/*,image/jpeg,image/png,image/webp,.mov,.mkv' + (mediaOnly ? '' : ',.srt,.vtt')
    input.click()
  }
  function dropInBin(e: { clientX: number; clientY: number; shiftKey: boolean }) {
    const box = document.querySelector('.library')?.getBoundingClientRect()
    return (
      e.shiftKey ||
      !!(
        box &&
        e.clientX >= box.left &&
        e.clientX < box.right &&
        e.clientY >= box.top &&
        e.clientY < box.bottom
      )
    )
  }
  async function importFiles(list: File[], mediaOnly = false) {
    if (!list.length || busy || scanning.current) return
    if (list.length === 1 && /\.(srt|vtt)$/i.test(list[0].name)) {
      if (mediaOnly) return message('자막 파일은 텍스트 탭 또는 타임라인에 추가하세요.')
      return importText(list[0])
    }
    const target = s.state.project.id
    if (!mediaOnly) {
      setAssist(false)
      pause()
    }
    const job = new AbortController()
    scanning.current = job
    try {
      const assets = await probe(
        list,
        (done) =>
          setBusy(
            list.length === 1
              ? '가져오는 중 · ' + list[0].name
              : '가져오는 중 · ' + done + ' / ' + list.length,
          ),
        job.signal,
      )
      job.signal.throwIfAborted()
      const files: Sources = Object.fromEntries(assets.map((a, i) => [a.id, list[i]]))
      if (target !== s.state.project.id) throw Error('프로젝트가 바뀌어 가져오기를 중단했습니다.')
      if (mediaOnly) {
        if (act({ type: 'import', assets, clips: [] }, undefined, undefined, files))
          message(assets.length + '개 원본을 미디어에만 추가했습니다.')
        return
      }
      const now = s.state.project,
        vs = endOfLane(now, 'V1'),
        as = endOfLane(now, 'A1')
      let v = vs,
        a = as
      const clips = assets.map((asset) => {
        const video = asset.kind !== 'audio'
        const c = clip(asset, video ? v : a)
        if (video) v += c.len
        else a += c.len
        return c
      })
      if (innerWidth <= 950) setLeft(false)
      if (act({ type: 'import', assets, clips }, clips[0].id, clips[0].start, files))
        message(assets.length + '개 파일을 타임라인에 추가했습니다.')
    } catch (e) {
      message(job.signal.aborted ? '가져오기를 취소했습니다.' : e)
    } finally {
      scanning.current = null
      setBusy('')
    }
  }
  function navigate(control: Extract<Transport, { type: 'jump' | 'mark_range' }>) {
    try {
      runControl(control)
    } catch (e) {
      message(e)
    }
  }
  function stepCut(dir: number, marker = false) {
    navigate({
      type: 'jump',
      to: marker ? (dir < 0 ? 'previousMarker' : 'nextMarker') : dir < 0 ? 'previousPoint' : 'nextPoint',
    })
  }
  function multicam() {
    try {
      if (!item || project.locks[item.lane]) throw Error('잠기지 않은 기준 영상 하나를 선택하세요.')
      cameraRun(project, item)
      if (project.assets.filter((a) => a.kind === 'video').length < 2)
        throw Error('미디어에 카메라 영상을 하나 더 추가하세요.')
      open('multicam')
    } catch (e) {
      message(e)
    }
  }
  const [sequenceSource, setSequenceSource] = useState('')
  const [usage, setUsage] = useState<{ id: string; frame: number }>()
  function showUses(clip?: Clip, position = head) {
    const id = clip?.sequence ?? project.focus?.path.at(-1)?.seq
    if (!id) throw Error('중첩 시퀀스를 선택하거나 열어 주세요.')
    const frame = clip?.sequence ? clip.offset + (at(clip, position) ? position - clip.start : 0) : position
    setUsage({ id, frame })
    open('sequenceUses')
  }
  function open(m: string) {
    pause()
    setModal(m)
    if (m === 'queue') setProof(undefined)
    if (m === 'export') {
      setToast('')
      setOutput(undefined)
    }
    if (m === 'project') setProjectRequest(undefined)
  }
  const [repair, setRepair] = useState<{ request: MissingMedia; retry: () => void }>()
  async function restoreProject(
    read: () => Promise<{
      project: Project
      files: Sources
      selection?: string
      head?: number
      stored?: boolean
      picked?: string[]
    }>,
  ) {
    setBusy('원본을 확인하는 중')
    setModal('')
    try {
      const revision = s.state.revision
      const result = await read()
      if (s.state.revision !== revision)
        throw Error('원본을 여는 동안 편집 상태가 바뀌었습니다. 다시 선택하세요.')
      pause()
      setRange({})
      setZoom(1)
      setTemp(undefined)
      setRepeat(false)
      if (result.stored) Object.assign(s.files, result.files)
      s.commit(
        result.project,
        result.selection || '',
        result.head || 0,
        result.stored ? {} : result.files,
        true,
        result.picked,
      )
      await s.saved()
      message('프로젝트를 열었습니다.')
    } catch (e) {
      if (e instanceof MissingMedia) {
        setRepair({ request: e, retry: () => void restoreProject(read) })
        setModal('relink')
      } else message(e)
    } finally {
      setBusy('')
    }
  }
  async function duplicateProject(title: string) {
    const { project, head, selection, revision, picked } = s.state
    setBusy('사본을 만드는 중')
    setModal('')
    try {
      // The bundled film has no saved snapshot until its first edit.
      if (!revision) s.commit(project, selection, head, {}, false, picked)
      const expected = s.state.revision
      await s.saved()
      if (s.state.revision !== expected) throw Error('사본을 준비하는 동안 편집 상태가 바뀌었습니다.')
      s.commit({ ...project, title, id: newId() }, selection, head, {}, true, picked)
      await s.saved()
      message('사본을 열었습니다. 원래 편집본은 최근 프로젝트에 있습니다.')
    } catch (e) {
      message(e)
    } finally {
      setBusy('')
    }
  }
  async function exportBackup(timeline?: Project) {
    setBusy('원본을 포함해 백업하는 중')
    setModal('')
    try {
      download(
        await backup(timeline ?? project, s.files),
        project.title + (timeline ? '-timeline' : '') + '.framecut',
      )
    } catch (e) {
      message(e)
    } finally {
      setBusy('')
    }
  }
  function reset(demo?: 'travel' | 'studio') {
    pause()
    const next =
      demo === 'studio' ? studio(peaks) : demo ? initial() : { project: blank(), head: 0, selection: '' }
    s.commit(next.project, next.selection, next.head)
    setAssist(false)
    if (demo === 'studio') message('네 시점의 오프닝을 더블클릭하면 안쪽의 네 컷을 편집할 수 있습니다.')
    setModal('')
    setZoom(1)
    setRange({})
    setTemp(undefined)
    setRepeat(false)
  }
  function versions() {
    openings(project)
    open('versions')
  }
  async function saveVersion(next: Project) {
    setModal('')
    pause()
    const revision = s.state.revision
    try {
      await s.saved()
      if (s.state.revision !== revision) throw Error('프로젝트가 바뀌었습니다. 다시 시도하세요.')
      if (!revision) {
        s.commit(project, selection, head, {}, false)
        await s.saved()
      }
      s.commit(next, next.clips.find((c) => c.start === 0 && c.lane === 'V1')?.id || '', 0)
      setRange({})
      setZoom(1)
      setRepeat(false)
      setAssist(false)
      await s.saved()
      message('원본과 세로 버전을 모두 저장했습니다.')
    } catch (e) {
      message(e)
    }
  }
  const [reading, setReading] = useState<Extract<Transport, { type: 'review_captions' }>>()
  function jumpToCaption(c: Clip) {
    select(c.id)
    seek(c.start)
    setAssist(false)
    if (innerWidth <= 950) setLeft(false)
    setRight(true)
  }
  function runControl(control: Transport, fromClick = false) {
    if (busy || modal || sample || document.querySelector('dialog[open]'))
      throw Error('열려 있는 창을 닫거나 현재 작업이 끝난 뒤에 요청하세요.')
    switch (control.type) {
      case 'review_captions': {
        const lane = control.lane ?? captionTarget(project)
        if (!textRows(layout(project)).includes(lane)) throw Error(lane + ' 자막 트랙을 찾을 수 없습니다.')
        if (fromClick || control.show) {
          setReading(control)
          open('captionReview')
          return { awaitingSelection: true }
        }
        return import('./caption-review.ts').then(({ reviewPage }) =>
          reviewPage(
            project,
            lane,
            {
              profile: control.profile ?? 'korean',
              minGap: control.minGap ?? 2,
              maxCps: control.maxCps,
              maxWidth: control.maxWidth,
            },
            control.offset,
          ),
        )
      }
      case 'prepare_project':
        open('project')
        setProjectRequest(control)
        return { awaitingSelection: true, reconnectAfterSwitch: true }
      case 'prepare_sample':
        if (fromClick) {
          reset(control.sample)
          return { accepted: true }
        }
        setModal(control.sample === 'studio' ? 'studioSample' : 'travelSample')
        return { awaitingSelection: true }
      case 'prepare_import': {
        const mediaOnly = control.destination === 'media'
        if (fromClick) chooseFiles(mediaOnly)
        else setModal(mediaOnly ? 'importMedia' : 'importTimeline')
        return { awaitingSelection: true, destination: control.destination }
      }
      case 'jump': {
        const frame = jumpFrame(project, s.state.head, control.to, range)
        seek(frame)
        return { accepted: true, frame }
      }
      case 'mark_range': {
        const span = markRange(project, s.state.head, control.source, s.picked)
        setRange(span)
        return { accepted: true, range: span }
      }
      case 'track_select': {
        if (control.frame !== undefined && control.frame > total)
          throw Error('시퀀스 안의 위치를 선택하세요.')
        const frame = pick(control)
        return { frame, total: s.picked.length, selectedIds: s.picked.slice(0, 100) }
      }
      case 'seek':
        if (control.frame > total) throw Error('시퀀스 안의 위치를 선택하세요.')
        seek(control.frame)
        break
      case 'range':
        if (control.b <= control.a || control.b > total) throw Error('시퀀스 안에 구간을 설정하세요.')
        setRange({ a: control.a, b: control.b })
        break
      case 'clear_range':
        setRange({})
        break
      case 'repeat':
        setRepeat(control.on)
        break
      case 'preview_color':
        changeColor(control.on)
        break
      case 'comparison':
        comparison.control(control)
        break
      case 'scopes':
        showScopes(control.mode)
        break
      case 'preview_render_range':
        preparePreview(control.action === 'clear')
        break
      case 'preview_rate':
        changeRate(control.fps)
        break
      case 'quality':
        pause()
        setQuality(control.size)
        break
      case 'zoom':
        setZoom(
          Math.min(control.factor, Math.max(5, (9 * Math.max(60, total)) / Math.max(1, innerWidth - 180))),
        )
        break
      case 'pause':
        pause()
        break
      case 'play':
        if (!total) throw Error('시퀀스가 비어 있습니다.')
        if (!engine.running || engine.reviewSpeed || control.speed !== undefined)
          startPlayback(s.state.project, control.speed ?? 1)
        break
      case 'compare_vertical':
        versions()
        return { awaitingSelection: true }
      case 'guides':
        setGuides(control.on)
        break
      case 'snap':
        setSnap(control.on)
        break
      case 'open_panel':
        if (
          control.name === 'colorPresets' &&
          !p.clips.some((c) => isVideo(c.lane) && s.picked.includes(c.id))
        )
          throw Error('영상을 선택하세요.')
        if (control.name === 'sequenceUses') {
          showUses(item)
          return { awaitingSelection: true }
        }
        if (control.name === 'sequencePath' && !p.focus) throw Error('중첩 시퀀스 안에서 경로를 확인하세요.')
        if (control.name === 'cameraAudio' && !item?.rig) throw Error('멀티캠을 적용한 컷을 선택하세요.')
        if (
          (control.name === 'whiteBalance' || control.name === 'polygon' || control.name === 'matchColor') &&
          (!item || !isVideo(item.lane) || p.locks[item.lane] || item.disabled || p.muted[item.lane])
        )
          throw Error('보이는 영상이나 조정 레이어를 선택하세요.')
        if (control.name === 'matchColor' && !comparison.value) throw Error('비교할 화면을 먼저 고정하세요.')
        if (control.name === 'mask' && !item?.adjustment) throw Error('조정 레이어를 먼저 선택하세요.')
        open(control.name)
        return { awaitingSelection: true }
      case 'preview_render': {
        const view = renders.proof(project.id, control.job, control.frame)
        open('queue')
        setProof(view)
        return { awaitingSelection: true }
      }
      case 'find_sequence':
        return sequenceUsagePage(project, control.sequence, control.sourceFrame, control.offset)
      case 'find_source': {
        const uses = sourceUses(project, control.asset, control.sourceFrame)
        const offset = control.offset ?? 0
        return { total: uses.length, uses: uses.slice(offset, offset + 100) }
      }
      case 'match_frame':
        return reveal(control.frame, control.clipId)
      case 'open_source': {
        const asset = project.assets.find((a) => a.id === control.asset)
        if (!asset) throw Error('미디어를 찾을 수 없습니다.')
        const span = control.span
        const colorFrame = control.colorFrame
        if (
          colorFrame !== undefined &&
          (asset.kind === 'audio' ||
            colorFrame >= asset.frames ||
            (asset.kind === 'image' && colorFrame !== 0))
        )
          throw Error('원본 색 보정을 확인할 영상 프레임이나 사진의 0번 프레임을 선택하세요.')
        if (span) {
          if (asset.kind === 'image' || span.b <= span.a || span.b > asset.frames)
            throw Error('유효한 원본 구간을 지정하세요.')
          marks.current.set(asset.id, span)
        }
        pause()
        setSourceView({ asset, colorFrame })
        return { awaitingSelection: true }
      }
      case 'transcribe':
        open('speech')
        return { awaitingSelection: true }
      case 'prepare_export':
        if (!total || (control.useRange && !region)) throw Error('내보내기 구간을 먼저 설정하세요.')
        if (control.inspectFrame !== undefined) {
          if (control.format && control.format !== 'mp4')
            throw Error('출력 프레임 확인은 MP4에서 사용하세요.')
          const count = outputTiming(
            control.fps ?? 30,
            control.useRange ? region!.b - region!.a : total,
          ).count
          if (control.inspectFrame > count) throw Error('출력 프레임 번호는 1부터 ' + count + '까지입니다.')
        }
        if (control.bitrateMbps !== undefined && control.format && control.format !== 'mp4')
          throw Error('비트레이트는 MP4에서만 설정하세요.')
        if (control.fps !== undefined && control.format && control.format !== 'mp4')
          throw Error('프레임 속도는 MP4에서만 설정하세요.')
        if (control.format === 'png' && control.useRange)
          throw Error('PNG는 현재 프레임만 저장할 수 있습니다.')
        if (control.format === 'png' && control.checkAudio)
          throw Error('음량 검수는 MP4와 WAV에서만 사용할 수 있습니다.')
        if (control.editions) {
          if ((control.format && control.format !== 'mp4') || control.checkAudio)
            throw Error('언어별 출력은 MP4에서 음량 검수를 끄고 사용하세요.')
          const span = control.useRange ? region! : { a: 0, b: total }
          checkEditions(
            project,
            span,
            control.editions === 'all' ? editions(project, span) : control.editions,
          )
        }
        open('export')
        setOutput(control)
        setSize(control.size)
        return { awaitingSave: true }
    }
    return { accepted: true }
  }
  const mark = () => act({ type: 'marker', frame: s.state.head })
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      const target = e.target
      if (
        !(target instanceof Element) ||
        modal ||
        sample ||
        take ||
        document.querySelector('dialog[open]') ||
        e.isComposing ||
        (e.code === 'Space' && target.matches('summary')) ||
        target.matches('input,textarea,select,[contenteditable=true]')
      )
        return
      if (e.code === 'Escape' && scanning.current) {
        e.preventDefault()
        scanning.current.abort()
        return
      }
      if (e.ctrlKey || e.metaKey) {
        const commands: Record<string, () => void> = {
          KeyI: () => chooseFiles(true),
          KeyA: () => pick(project.clips.filter((c) => !project.locks[c.lane]).map((c) => c.id)),
          KeyG: () => group(e.shiftKey),
          KeyC: () => copySelected(false),
          KeyX: () => copySelected(true),
          KeyV: e.altKey ? pasteAttributes : paste,
          KeyU: () => {
            if (s.picked.length) act({ type: 'enabled', ids: s.picked, on: !!item?.disabled })
          },
        }
        if (commands[e.code]) {
          e.preventDefault()
          commands[e.code]()
          return
        }
        if (e.code === 'KeyK') {
          e.preventDefault()
          toggleAssistant()
        }
        if (e.code === 'KeyZ') {
          e.preventDefault()
          history(!e.shiftKey)
        }
        if (e.code === 'KeyD') {
          e.preventDefault()
          duplicate()
        }
        if (e.code === 'KeyO') {
          e.preventDefault()
          chooseFiles()
        }
        if (e.code === 'KeyS') {
          e.preventDefault()
          message(s.status)
        }
        return
      }
      if (e.code === 'Enter' && e.altKey) {
        e.preventDefault()
        if (!e.repeat) previewAction()
        return
      }
      const key = e.code
      const ops: Record<string, () => void> = {
        Space: play,
        KeyD: () => {
          if (item) act({ type: 'transition', kind: 'dissolve', id: item.id })
          else message('전환을 적용할 앞쪽 클립을 선택하세요.')
        },
        KeyK: pause,
        Semicolon: () => zone(),
        Quote: () => zone(true),
        KeyQ: () => rippleEdge('left'),
        KeyW: () => rippleEdge('right'),
        KeyL: () => {
          if (e.altKey) seek(s.state.head + FPS)
          else if (e.shiftKey) adjustment()
          else if (!e.repeat) scan(1)
        },
        KeyJ: () => {
          if (e.altKey) seek(s.state.head - FPS)
          else if (!e.repeat) scan(-1)
        },
        ArrowLeft: () =>
          e.altKey
            ? nudge(e.shiftKey ? -10 : -1)
            : seek(s.state.head - (e.shiftKey ? 10 : 1), e.shiftKey ? 0 : -1),
        ArrowRight: () =>
          e.altKey
            ? nudge(e.shiftKey ? 10 : 1)
            : seek(s.state.head + (e.shiftKey ? 10 : 1), e.shiftKey ? 0 : 1),
        ArrowUp: () => (e.altKey ? nudge(0, -1) : stepCut(-1, e.shiftKey)),
        ArrowDown: () => (e.altKey ? nudge(0, 1) : stepCut(1, e.shiftKey)),
        Home: () => seek(0),
        End: () => seek(total),
        KeyS: () => (e.shiftKey ? cutAll() : split()),
        KeyT: () => addText(),
        KeyH: () => setGuides(!guides),
        KeyG: () => {
          if (e.shiftKey) changeColor(!showColor)
          else if (e.altKey && total) open('gaps')
        },
        KeyB: () => {
          if (e.shiftKey) comparison.toggle()
        },
        KeyC: () => {
          if (e.shiftKey) showScopes(left && scopes !== 'off' ? 'off' : 'waveform')
        },
        KeyF: e.shiftKey ? matchFrame : toggleDirect,
        KeyN: () => (e.shiftKey ? open('nest') : setSnap(!snap)),
        KeyM: e.altKey ? () => open('markerList') : e.shiftKey ? multicam : mark,
        KeyP: () => {
          if (e.shiftKey) changeRate(previewRate === 60 ? 30 : 60)
        },
        KeyU: () => {
          if (e.shiftKey) {
            if (item?.rig) open('cameraAudio')
            else message('멀티캠을 적용한 컷을 선택하세요.')
          }
        },
        KeyE: () => {
          if (e.shiftKey) open('queue')
          else if (total) open('export')
        },
        KeyR: () => openNotes(),
        KeyI: () =>
          e.shiftKey ? navigate({ type: 'jump', to: 'in' }) : setRange({ ...range, a: s.state.head }),
        KeyO: () =>
          e.shiftKey ? navigate({ type: 'jump', to: 'out' }) : setRange({ ...range, b: s.state.head }),
        KeyX: () =>
          e.altKey
            ? setRange({})
            : navigate({ type: 'mark_range', source: e.shiftKey ? 'selection' : 'clip' }),
        Backspace: () => remove(e.shiftKey),
        Delete: () => remove(e.shiftKey),
        Escape: () => {
          if (comparison.value) return comparison.close()
          setRange({})
          setTemp(undefined)
          setDirect(false)
          select('')
        },
        Equal: () =>
          setZoom(
            Math.min(
              Math.max(5, (9 * Math.max(total, 60)) / Math.max(1, innerWidth - 180)),
              zoomControl.current.value * 1.3,
            ),
          ),
        Minus: () => setZoom(Math.max(0.55, zoomControl.current.value / 1.3)),
        KeyZ: () => {
          if (e.shiftKey) setZoom(1)
        },
        Slash: () => open('keys'),
      }
      if (ops[key]) {
        e.preventDefault()
        ops[key]()
      }
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  })
  const fullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void stage.current?.requestFullscreen()
  }
  return (
    <main
      className="app"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          e.dataTransfer.dropEffect = 'copy'
          setDropping(dropInBin(e) ? 'media' : 'timeline')
        }
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDropping('')
        void importFiles(Array.from(e.dataTransfer.files), dropInBin(e))
      }}
    >
      <input
        ref={archiveFile}
        type="file"
        data-testid="archive"
        hidden
        accept=".framecut"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void restoreProject(() => unpack(f))
          e.target.value = ''
        }}
      />
      <input
        ref={file}
        type="file"
        accept="video/*,audio/*,image/jpeg,image/png,image/webp,.mov,.mkv,.srt,.vtt"
        multiple
        hidden
        onChange={(e) => {
          void importFiles(Array.from(e.target.files || []), e.target.dataset.target === 'media')
          e.target.dataset.target = 'timeline'
          e.target.value = ''
        }}
      />
      <header className="top">
        <div className="brand">
          <img src="/logo.svg" alt="" />
          Framecut
        </div>
        <i />
        <Icon icon={Menu} label="프로젝트 메뉴" onClick={() => open('project')} />
        {project.focus ? (
          <SequenceBack
            p={project}
            overview={() => open('sequencePath')}
            back={() => act({ type: 'closeSequence' })}
          />
        ) : title ? (
          <input
            className="project-name"
            aria-label="프로젝트 이름"
            defaultValue={project.title}
            autoFocus
            onFocus={(e) => e.target.select()}
            onBlur={(e) => {
              if (e.target.value.trim() !== project.title) act({ type: 'rename', title: e.target.value })
              setTitle(false)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') {
                e.currentTarget.value = project.title
                e.currentTarget.blur()
              }
            }}
          />
        ) : (
          <button className="project-name" onClick={() => setTitle(true)} title="이름 변경">
            {project.title}
          </button>
        )}
        <SaveStatus s={s} message={message} />
        <i />
        <Icon label="실행 취소" icon={Undo2} disabled={!s.past.length} onClick={() => history(true)} />
        <Icon label="다시 실행" icon={Redo2} disabled={!s.future.length} onClick={() => history(false)} />
        <button
          className={'mcp-button right ' + (assist ? 'connected' : '')}
          title="편집 명령 (⌘ / Ctrl + K)"
          aria-label="편집 명령"
          onClick={toggleAssistant}
        >
          <Command size={15} />
          <span>편집 명령</span>
        </button>
        <Pairing
          key={project.id}
          s={s}
          controls={{
            run: runControl,
            read: () => ({
              range,
              zoom: zoomControl.current.value,
              guides,
              snap,
              panel: modal || undefined,
              source: sample?.id,
              sourceMarks: Object.fromEntries(marks.current),
              playing: engine.running,
              speed: engine.running ? (engine.reviewSpeed ?? 1) : 0,
              previewRate,
              renderedRange: engine.previewCache.get(),
              comparison: comparison.report(),
              previewColor: showColor,
              scopes: left && scopes !== 'off' ? { mode: scopes, reading: scopeReading.current } : null,
              playback: engine.reviewSpeed ? null : playbackReport(engine, project.id),
              repeat,
              quality,
              exportProgress: progress.current,
              renderQueue: renders.status(project.id),
              outputAudio:
                review?.id === project.id && review.revision === revision ? review.result : undefined,
            }),
          }}
          seek={seek}
          pause={pause}
          add={(f) => void importFiles([f])}
        />
        <Icon label="단축키" icon={Keyboard} size={19} onClick={() => open('keys')} />
        <i />
        <Icon
          label="미디어 패널"
          icon={PanelLeft}
          onClick={() => {
            if (innerWidth <= 950) setRight(false)
            setLeft(!left)
          }}
        />
        <Icon
          label="속성 패널"
          icon={PanelRight}
          onClick={() => {
            if (innerWidth <= 950) setLeft(false)
            if (noteRequest && right) {
              setSide(undefined)
              return
            }
            setRight(!right)
          }}
        />
        <QueueButton open={() => open('queue')} />
        <button className="primary export" disabled={!total} onClick={() => open('export')}>
          <ArrowUpFromLine size={16} />
          내보내기
        </button>
      </header>
      <SaveWarning s={s} backup={exportBackup} />
      <div className={'workspace ' + (!left ? 'no-left ' : '') + (!right ? 'no-right' : '')}>
        {left && (
          <Library
            arrange={() => open('montage')}
            scope={scopes}
            showScopes={showScopes}
            reading={scopeReading}
            source={engine.canvas}
            captionAction={(a) => act(a, '')}
            viewSequence={(id) => {
              setSequenceSource(id)
              open('sequenceSource')
            }}
            insertSequence={(sequence) =>
              act({ type: 'placeSequence', sequence, lane: 'V1', frame: duration(project) })
            }
            adjustment={adjustment}
            manageProxies={() => open('proxy')}
            speech={() => open('speech')}
            project={project}
            reviewCaptions={() => {
              setReading(undefined)
              open('captionReview')
            }}
            exportText={exportText}
            importText={importText}
            jump={jumpToCaption}
            importFile={chooseFiles}
            insert={(a) => insert(a)}
            addText={addText}
            inspect={(a) => {
              pause()
              setSample(a)
            }}
          />
        )}
        <div className="monitor panel" ref={stage}>
          <header>
            <b>미리보기</b>
            <PlaybackHealth
              hasRange={!!region}
              prepare={previewAction}
              comparison={!!comparison.value}
              showColor={showColor}
              changeColor={changeColor}
              compare={comparison.toggle}
              key={project.id}
              engine={engine}
              proxies={proxies.manager}
              manageProxies={() => open('proxy')}
              id={project.id}
              playing={speed === 1}
              quality={quality}
              rate={previewRate}
              changeRate={changeRate}
              total={total}
              resize={(n) => {
                pause()
                setQuality(n)
              }}
              seek={seek}
            />
            <div className="right" />
            <Meter engine={engine} />
            <Icon
              icon={LocateFixed}
              label="원본 프레임 찾기 (Shift+F)"
              disabled={!total}
              onClick={matchFrame}
            />
            <Icon icon={Scan} label="화면에서 변형 (F)" active={direct} onClick={toggleDirect} />
            <Icon icon={Grid3X3} label="안전 영역 (H)" active={guides} onClick={() => setGuides(!guides)} />
            <Icon icon={SlidersVertical} label="오디오 트랙 믹서" onClick={() => open('mixer')} />
            {proxies.control}
            <label className="select">
              <Monitor />
              {p.ratio}
              <ChevronDown />
              <select
                aria-label="화면 비율"
                value={p.ratio}
                onChange={(e) => act({ type: 'ratio', ratio: e.target.value as Project['ratio'] })}
              >
                {['16:9', '9:16', '1:1'].map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </label>
            <label className="select">
              {quality}p<ChevronDown />
              <select
                aria-label="미리보기 해상도"
                value={quality}
                onChange={(e) => {
                  pause()
                  setQuality(+e.target.value)
                }}
              >
                {[360, 540, 720, 1080].map((r) => (
                  <option value={r} key={r}>
                    {r}p
                  </option>
                ))}
              </select>
            </label>
          </header>
          <div className="stage" onDoubleClick={fullscreen}>
            <canvas
              ref={(el) => {
                engine.canvas = el
              }}
              width={width}
              height={height}
              aria-label="영상 미리보기"
              onClick={play}
            />
            {speed !== 0 && speed !== 1 && (
              <button
                className="review-badge"
                aria-label="셔틀 재생 정지"
                title="K · 정지"
                onDoubleClick={(e) => e.stopPropagation()}
                onClick={pause}
              >
                {speed < 0 ? '◀◀ 역방향' : '▶▶ 정방향'} {Math.abs(speed)}× · 음소거
              </button>
            )}
            {!showColor && !!total && (
              <button
                className="color-bypass"
                aria-label="미리보기 색 보정 다시 켜기"
                title="미리보기 색 보정 다시 켜기 (Shift+G) · 내보내기에는 보정 적용"
                onClick={() => changeColor(true)}
                onDoubleClick={(e) => e.stopPropagation()}
              >
                색 보정 꺼짐 · 다시 켜기
              </button>
            )}
            {comparison.value && (
              <ReferenceView
                match={() => {
                  if (
                    !item ||
                    !isVideo(item.lane) ||
                    p.locks[item.lane] ||
                    item.disabled ||
                    p.muted[item.lane]
                  )
                    return message('색을 맞출 영상이나 조정 레이어 한 개를 선택하세요.')
                  open('matchColor')
                }}
                value={comparison.value}
                change={comparison.change}
                seek={seek}
                total={total}
              />
            )}
            {(direct || guides) && comparison.value?.layout !== 'side' && (
              <Overlay
                engine={engine}
                project={p}
                head={head}
                selection={s.picked.length === 1 ? item : undefined}
                enabled={direct && !playing && !temp?.clips.some((c) => c.id === selection && c.disabled)}
                guides={guides}
                patch={patch}
                source={temp ? project.clips.find((c) => c.id === selection) : item}
                gradient={(gradient, preview) => {
                  if (
                    !item ||
                    item.id !== s.state.selection ||
                    head !== s.state.head ||
                    revision !== s.state.revision
                  )
                    return
                  const action: Action = { type: 'grade', id: item.id, patch: { gradient } }
                  if (!preview) {
                    if (!act(action)) setTemp(undefined)
                  } else {
                    // Repaint a validated handle position without rechecking
                    // every track and nested instance on each pointer move.
                    const i = project.clips.findIndex((c) => c.id === item.id)
                    const clip = project.clips[i]
                    if (!clip || project.locks[clip.lane]) return
                    setTemp({
                      ...project,
                      clips: project.clips.with(i, { ...clip, grade: { ...clip.grade, gradient } }),
                    })
                  }
                }}
                clear={() => setTemp(undefined)}
              />
            )}
            {!total && (
              <button className="empty-stage" onClick={() => chooseFiles()}>
                <Upload size={26} />
                영상, 이미지, 음원을 놓으세요<span>클릭하여 파일 가져오기</span>
              </button>
            )}
          </div>
          <div className="transport">
            <div className="times">
              {editingHead ? (
                <input
                  aria-label="재생 위치"
                  defaultValue={tc(head)}
                  autoFocus
                  onFocus={(e) => e.target.select()}
                  onBlur={(e) => {
                    try {
                      seek(parseTc(e.target.value))
                    } catch (e) {
                      message(e)
                    }
                    setEditingHead(false)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur()
                    if (e.key === 'Escape') {
                      e.currentTarget.value = tc(head)
                      e.currentTarget.blur()
                    }
                  }}
                />
              ) : (
                <button
                  ref={counter}
                  title="재생 위치"
                  aria-label="재생 위치"
                  onClick={() => {
                    pause()
                    setEditingHead(true)
                  }}
                >
                  {tc(head)}
                </button>
              )}
              <span>/</span>
              <span>{tc(total)}</span>
            </div>
            <div className="player-buttons">
              <Icon icon={SkipBack} label="이전 컷" onClick={() => stepCut(-1)} />
              <Icon label="이전 프레임" icon={ChevronLeft} onClick={() => seek(s.state.head - 1, -1)} />
              <Icon
                label={playing ? '일시 정지' : '재생'}
                icon={playing ? Pause : Play}
                size={21}
                className="play"
                disabled={!total}
                onClick={play}
              />
              <Icon label="다음 프레임" icon={ChevronRight} onClick={() => seek(s.state.head + 1, 1)} />
              <Icon icon={SkipForward} label="다음 컷" onClick={() => stepCut(1)} />
            </div>
            <Icon
              label="반복 재생"
              icon={Repeat2}
              active={repeat}
              className="right"
              onClick={() => setRepeat(!repeat)}
            />
            <Icon label="전체 화면" icon={Maximize2} onClick={fullscreen} />
          </div>
        </div>
        {right &&
          (noteRequest ? (
            <FrameNotes
              key={noteScope}
              scope={noteScope}
              draft={noteDraft}
              request={noteRequest}
              p={project}
              head={head}
              frames={total}
              act={act}
              pause={pause}
              seek={seek}
              close={() => {
                setSide(undefined)
                setRight(innerWidth > 950)
              }}
            />
          ) : assist ? (
            <Assistant
              runControl={(control) => runControl(control, true)}
              speech={() => open('speech')}
              key={p.id}
              range={region}
              s={s}
              seek={seek}
              pause={pause}
              close={() => {
                setAssist(false)
                setRight(innerWidth > 950)
              }}
              undo={() => history(true)}
            />
          ) : s.picked.length > 1 ? (
            <SelectionPanel
              presets={() => open('colorPresets')}
              syncRecording={() => open('recording')}
              nest={() => open('nest')}
              normalize={() => open('normalize')}
              p={project}
              ids={s.picked}
              act={act}
              seek={seek}
              pasteAttributes={pasteAttributes}
              copy={() => copySelected(false)}
              duplicate={duplicate}
            />
          ) : (
            <Inspector
              audioMonitor={{
                project,
                engine,
                current: () => s.state.project,
                loop: repeat ? { a: range.a ?? 0, b: range.b ?? total } : undefined,
              }}
              nest={() => open('nest')}
              uses={() => showUses(item)}
              independent={() => open('independent')}
              expand={() => open('expandSequence')}
              inside={() => item && act({ type: 'openSequence', id: item.id })}
              multicam={multicam}
              microphones={() => open('cameraAudio')}
              presets={() => open('colorPresets')}
              balance={() => open('whiteBalance')}
              trackMask={() => open('mask')}
              polygon={() => open('polygon')}
              duck={() => open('duck')}
              normalize={() => open('normalize')}
              copy={() => copySelected(false)}
              pasteAttributes={pasteAttributes}
              head={head}
              dispatch={act}
              seek={seek}
              adjust={(type, delta) => item && act({ type, id: item.id, delta })}
              item={item}
              p={p}
              patch={patch}
            />
          ))}
      </div>
      <div
        className="splitter"
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId))
            setTlHeight(clamp(innerHeight - e.clientY - 9, 226, innerHeight - 340))
        }}
        onDoubleClick={() => setTlHeight(undefined)}
      />
      <div className="timeline-zone" style={{ height: tlHeight }}>
        <Timeline
          previewCache={engine.previewCache}
          showColor={showColor}
          message={message}
          gaps={() => open('gaps')}
          manage={() => open('tracks')}
          editRegion={() => zone()}
          files={s.files}
          {...{
            p,
            head,
            follow,
            playing,
            current: () => s.state.head,
            selected: selection,
            picked: s.picked,
            pick,
            group,
            seek,
            select,
            act,
            split,
            remove,
            insert,
            addText: () => addText(),
            mark,
            markerList: () => open('markerList'),
            openNotes,
            reviewing: !!noteRequest && right,
            range,
            setRange,
            dup: duplicate,
            zoomControl,
            snap,
            toggleSnap: () => setSnap(!snap),
          }}
        />
      </div>
      {modal === 'recording' && (
        <RecordingDialog
          key={revision}
          p={project}
          ids={s.picked}
          head={head}
          files={s.files}
          act={act}
          close={() => setModal('')}
        />
      )}
      {modal === 'expandSequence' && item && (
        <ExpandDialog key={revision} p={project} id={item.id} act={act} close={() => setModal('')} />
      )}
      {modal === 'independent' && item && (
        <IndependentDialog key={item.id} p={project} id={item.id} act={act} close={() => setModal('')} />
      )}
      {modal === 'nest' && <NestDialog p={project} ids={s.picked} act={act} close={() => setModal('')} />}
      {modal === 'pasteAttributes' && clipboard.current && clipboard.current.project === project.id && (
        <AttributeDialog
          p={project}
          source={clipboard.current.clips[0]}
          targets={members(project, s.picked).filter((c) => c.id !== clipboard.current?.clips[0].id)}
          act={act}
          close={() => setModal('')}
        />
      )}
      {modal === 'markerList' && (
        <MarkerList
          key={s.state.revision}
          p={project}
          range={region}
          head={head}
          close={() => setModal('')}
          seek={seek}
          apply={(op) => {
            if (s.state.project !== project) return message('편집 내용이 바뀌었습니다. 다시 열어 주세요.')
            if (act(op)) setModal('')
          }}
        />
      )}
      {modal === 'montage' && (
        <MontagePanel
          bank={engine.bank}
          p={project}
          range={region}
          marks={marks.current}
          close={() => setModal('')}
          apply={(next, id, frame) => {
            if (project !== s.state.project) return message('편집 내용이 변경되었습니다. 다시 열어 주세요.')
            setModal('')
            setTemp(undefined)
            s.commit(next, id, frame)
            if (innerWidth <= 950) setLeft(false)
          }}
        />
      )}
      {modal === 'gaps' && (
        <GapPanel
          p={project}
          head={head}
          range={region}
          close={() => setModal('')}
          apply={(next, to) => {
            if (project !== s.state.project) return message('편집 내용이 변경되었습니다. 다시 열어 주세요.')
            setModal('')
            setRange({})
            setTemp(undefined)
            s.commit(next, selection, to)
          }}
        />
      )}
      {modal === 'proxy' && <ProxyManager manager={proxies.manager} close={() => setModal('')} />}
      {modal === 'duck' && <DuckPanel s={s} act={act} close={() => setModal('')} />}
      {modal === 'normalize' && <PeakPanel s={s} close={() => setModal('')} />}
      {(modal === 'lift' || modal === 'extract') && region && (
        <ZonePanel
          p={project}
          {...region}
          mode={modal === 'lift' ? 'lift' : 'ripple'}
          close={() => setModal('')}
          apply={(op) => {
            if (act(op, '', region.a)) {
              setRange({})
              setModal('')
            }
          }}
        />
      )}
      {modal === 'colorPresets' && (
        <ColorPresetDialog
          p={project}
          ids={s.picked}
          head={head}
          files={s.files}
          close={() => setModal('')}
          commit={(next) => {
            if (s.state.project !== project) throw Error('작업 중 프로젝트가 바뀌었습니다. 다시 선택하세요.')
            pause()
            setTemp(undefined)
            s.commit(next, selection, head)
          }}
        />
      )}
      {modal === 'matchColor' && item && comparison.value && (
        <MatchColorDialog
          key={revision}
          p={project}
          item={item}
          reference={comparison.value}
          head={head}
          files={s.files}
          close={() => setModal('')}
          apply={(patch, f) => {
            if (act({ type: 'change', id: item.id, patch }, item.id, f)) setModal('')
          }}
        />
      )}
      {modal === 'whiteBalance' && item && (
        <BalanceDialog
          key={revision}
          p={project}
          item={item}
          files={s.files}
          head={head}
          close={() => setModal('')}
          apply={(part, f) => {
            if (act({ type: 'change', id: item.id, patch: part }, item.id, f)) setModal('')
          }}
        />
      )}
      {modal === 'sequenceCatalog' && (
        <SequenceCatalog
          p={project}
          initial={item?.sequence ?? p.focus?.path.at(-1)?.seq}
          close={() => setModal('')}
          apply={(op) => act(op)}
          inspect={(id) => {
            setSequenceSource(id)
            open('sequenceSource')
          }}
        />
      )}
      {modal === 'sequenceSource' && (
        <SequenceSource
          key={revision}
          p={project}
          files={s.files}
          id={sequenceSource}
          head={head}
          apply={(op) => {
            if (act(op)) setModal('')
          }}
          close={() => setModal('')}
        />
      )}
      {modal === 'sequenceUses' && usage && (
        <SequenceUses
          key={revision}
          p={project}
          sequence={usage.id}
          initial={usage.frame}
          close={() => setModal('')}
          go={(id, f) => {
            if (project.focus) {
              if (!act({ type: 'closeSequence', depth: 0 }, id, f)) return
            } else {
              select(id)
              seek(f)
            }
            setModal('')
          }}
        />
      )}
      {modal === 'sequencePath' && project.focus && (
        <SequencePath
          uses={(f) => showUses(undefined, f)}
          key={revision}
          p={project}
          sources={s.files}
          head={head}
          close={() => setModal('')}
          go={(depth, at, id) => {
            if (act({ type: 'closeSequence', depth }, id, at)) setModal('')
          }}
        />
      )}
      {modal === 'polygon' && item && isVideo(item.lane) && (
        <PolygonPanel
          key={revision}
          p={project}
          c={item}
          head={head}
          files={s.files}
          close={() => setModal('')}
          apply={(op, f) => {
            if (act(op, item.id, f)) setModal('')
          }}
        />
      )}
      {modal === 'mask' && item?.adjustment && (
        <MaskTracker
          key={revision}
          p={project}
          layer={item}
          head={head}
          files={s.files}
          close={() => setModal('')}
          apply={(op, f) => {
            if (act(op, op.id, f)) setModal('')
          }}
        />
      )}
      {modal === 'cameraAudio' && item?.rig && (
        <CameraAudio key={revision} p={project} item={item} apply={act} close={() => setModal('')} />
      )}
      {modal === 'multicam' && item && (
        <Multicam
          key={revision}
          p={project}
          c={item}
          bank={engine.bank}
          head={head}
          close={() => setModal('')}
          apply={(op, sel, f) => {
            if (act(op, sel, f)) setModal('')
          }}
        />
      )}
      {modal === 'tracks' && <TrackPanel p={project} act={act} close={() => setModal('')} />}
      {modal === 'mixer' && (
        <MixerPanel
          loop={repeat ? { a: range.a ?? 0, b: range.b ?? total } : undefined}
          range={region}
          seek={seek}
          files={s.files}
          p={project}
          engine={engine}
          play={play}
          playing={playing}
          act={(a) => {
            const resume = engine.running
            if (act(a) && resume && !engine.running) startPlayback(s.state.project)
          }}
          close={() => setModal('')}
        />
      )}
      {(modal === 'studioSample' || modal === 'travelSample') && (
        <Modal title="MCP · 실습 프로젝트 열기" close={() => setModal('')}>
          <p>
            새 프로젝트를 열고 현재 작업은 최근 프로젝트 목록에 보관합니다. 실행 취소로 돌아올 수 있습니다.
          </p>
          <button
            className="primary wide"
            onClick={() => reset(modal === 'studioSample' ? 'studio' : 'travel')}
          >
            {modal === 'studioSample' ? '멀티캠 실습 열기' : '여행 필름 샘플 열기'}
          </button>
        </Modal>
      )}
      {(modal === 'importMedia' || modal === 'importTimeline') && (
        <Modal title="MCP · 로컬 파일 가져오기" close={() => setModal('')}>
          <p>
            {modal === 'importMedia'
              ? '선택한 파일을 미디어에만 추가합니다.'
              : '선택한 파일을 타임라인의 V1과 A1 끝에 추가합니다.'}
          </p>
          <p>연결된 도구에서 파일명과 길이 등 편집 정보를 조회할 수 있습니다. 파일은 직접 선택하세요.</p>
          <button
            className="primary wide"
            onClick={() => {
              setModal('')
              chooseFiles(modal === 'importMedia')
            }}
          >
            <FolderOpen size={16} />
            파일 선택
          </button>
        </Modal>
      )}
      {modal === 'keys' && <Shortcuts close={() => setModal('')} />}
      {modal === 'speech' && <Speech s={s} close={() => setModal('')} seek={seek} />}
      {modal === 'exchange' && (
        <Exchange
          p={project}
          close={() => setModal('')}
          apply={(next) =>
            void restoreProject(async () => ({ project: next, files: {}, selection: next.clips[0]?.id }))
          }
        />
      )}
      {modal === 'relink' && repair && (
        <RelinkDialog
          request={repair.request}
          close={() => {
            setRepair(undefined)
            setModal('')
          }}
          resume={() => {
            setRepair(undefined)
            repair.retry()
          }}
        />
      )}
      {modal === 'project' && (
        <ProjectMenu
          s={s}
          request={projectRequest}
          close={() => setModal('')}
          reset={reset}
          versions={() => {
            try {
              versions()
            } catch (e) {
              setModal('')
              message(e)
            }
          }}
          choose={() => {
            setModal('')
            chooseFiles()
          }}
          clear={() => {
            act({ type: 'clear' }, '', 0)
            setModal('')
          }}
          catalog={() => open('sequenceCatalog')}
          exchange={() => open('exchange')}
          backup={exportBackup}
          restore={() => archiveFile.current?.click()}
          load={(item) => void restoreProject(() => savedProject(item))}
          duplicate={duplicateProject}
        />
      )}
      {modal === 'versions' && (
        <Versions
          p={project}
          bank={engine.bank}
          close={() => setModal('')}
          save={(q) => void saveVersion(q)}
        />
      )}
      {take && take.revision === revision && (
        <Takes
          take={take}
          p={project}
          bank={engine.bank}
          close={() => setTake(undefined)}
          apply={(a) => {
            if (act(a, take.clip.id, take.a)) setTake(undefined)
          }}
        />
      )}
      {sample && (
        <AssetModal
          project={project}
          initialColorFrame={sourceView.colorFrame}
          commitColor={(next) => {
            if (s.state.project !== project)
              throw Error('작업 중 프로젝트가 바뀌었습니다. 원본을 다시 선택하세요.')
            pause()
            setTemp(undefined)
            s.commit(next, selection, head)
            setSample(
              next.assets.find((a) => a.id === sample.id),
              sourceView.match,
            )
          }}
          match={sourceView.match}
          swap={
            item?.asset &&
            !item.rig &&
            !item.visual &&
            !item.adjustment &&
            !item.sequence &&
            (s.picked.length === 1 || (s.picked.length === 2 && !!item.group))
              ? {
                  p: project,
                  target: item,
                  head,
                  apply: (op) => {
                    if (act(op, item.id, at(item, head) ? head : item.start)) setSample(undefined)
                  },
                }
              : undefined
          }
          locate={(sourceFrame) => sourceUses(project, sample.id, sourceFrame)}
          jumpTo={({ clipId, a }) => {
            setSample(undefined)
            seek(a)
            select(clipId)
            requestAnimationFrame(() =>
              document
                .querySelector('.clip.selected')
                ?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
            )
          }}
          targets={layout(project).order}
          locks={project.locks}
          linked={followers(project, 'insert')}
          marks={marks.current}
          overlay={(span, audio) => place(sample, 'add', span, 'V2', audio, true)}
          proxy={proxies.options(sample)}
          compare={
            sample.kind === 'video' && item && isVideo(item.lane) && !p.locks[item.lane]
              ? (span) => {
                  const a = range.a ?? item.start,
                    b = range.b ?? stop(item)
                  if (a < item.start || b > stop(item) || a >= b || b - a > span.b - span.a) {
                    setSample(undefined)
                    message('한 클립 안에서 후보 길이보다 짧게 I/O 구간을 설정하세요.')
                    return
                  }
                  setTake({ clip: item, asset: sample, a, b, revision, cue: span.a })
                  setSample(undefined)
                }
              : undefined
          }
          region={region}
          place={(m, span, lane, audio, fitted) => place(sample, m, span, lane, audio, false, fitted)}
          asset={sample}
          files={s.files}
          close={() => setSample(undefined)}
        />
      )}
      {modal === 'review' && receipt && (
        <DeliveryReview
          receipt={receipt}
          record={(result) => setReview({ result, id: receipt.projectId, revision: receipt.revision })}
          seek={receipt.projectId === project.id && receipt.revision === revision ? seek : undefined}
          close={() => {
            setReceipt(undefined)
            setModal('')
          }}
        />
      )}
      {modal === 'captionReview' && (
        <CaptionReview
          p={project}
          initial={reading}
          act={act}
          jump={(c) => {
            setModal('')
            jumpToCaption(c)
          }}
          close={() => setModal('')}
        />
      )}
      {modal === 'queue' && (
        <QueuePanel
          initial={proof}
          project={project}
          jump={(f) => {
            setModal('')
            seek(f)
          }}
          canAdd={!!total}
          close={() => setModal('')}
          add={() => open('export')}
          review={(r) => {
            setReceipt(r)
            setModal('review')
          }}
        />
      )}
      {modal === 'export' && (
        <ExportDialog
          project={project}
          sources={s.files}
          revision={revision}
          head={head}
          region={region}
          initial={output}
          size={size}
          setSize={setSize}
          meter={progress}
          queued={(id) => {
            setModal('')
            message('대기열에 추가했습니다 · #' + id + '　Shift+E로 진행 확인')
          }}
          close={() => setModal('')}
          done={(label, receipt) => {
            setReview(undefined)
            if (receipt) {
              setReceipt(receipt)
              setModal('review')
            } else {
              setModal('')
              message(label + ' 내보내기를 마쳤습니다.')
            }
          }}
        />
      )}
      {dropping && (
        <div className="dropping" onDragLeave={() => setDropping('')}>
          <Upload size={32} />
          {dropping === 'media' ? '미디어에만 추가' : '타임라인 끝에 추가'}
          <small>
            {dropping === 'media'
              ? '현재 편집 유지'
              : 'Shift를 누르거나 미디어 패널에 놓으면 원본만 가져옵니다.'}
          </small>
        </div>
      )}
      {(busy || toast) && !modal && (
        <output>
          {busy || toast}
          {busy && scanning.current && (
            <button
              className="stop-import"
              aria-label="가져오기 취소"
              onClick={() => scanning.current?.abort()}
            >
              취소 <kbd>Esc</kbd>
            </button>
          )}
        </output>
      )}
    </main>
  )
}
if (import.meta.env.DEV)
  Object.assign(window, {
    __fcStats: () => structuredClone(engine.stats),
    __fcCache: () => ({
      inputs: engine.bank.map.size,
      blobs: Object.keys(engine.bank.files).length,
      retired: engine.bank.retired.length,
      colors: !!engine.bank.colors,
    }),
  })
