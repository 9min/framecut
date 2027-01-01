import { timelineIndex, assetIndex } from './frame-index.ts'
import { noteIndex, noteLabels } from './notes.ts'
import type { Sequence } from './sequences.ts'
import { fadeLevel, shapeLevel, setFade, fadeNames } from './fades.ts'
import { markerGroups, markerIndex } from './markers.ts'
import { snapOffset } from './snap.ts'
import { members, type TrackSelection } from './selection.ts'
import { stretchAction, stretchBounds, stretchGhost, type Stretch } from './stretch-edge.ts'
import { Gauge, Link2, Unlink2, ChevronsLeft, ChevronsRight } from 'lucide-react'
import { transitionNames } from './transitions.ts'
import { pictureTime, rateLabel } from './retime.ts'
import { micAngle, projectMic } from './camera-mic.ts'
import { Wave, useWaveforms } from './waveform.tsx'
import type { Sources } from './media.ts'
import {
  Fragment,
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent,
} from 'react'
import type { PreviewCache } from './preview-cache.ts'
import {
  FoldHorizontal,
  ArrowLeftToLine,
  ArrowRightToLine,
  Copy,
  Eye,
  EyeOff,
  Film,
  Layers2,
  Lock,
  LockOpen,
  Magnet,
  MapPin,
  ListOrdered,
  MessageSquareText,
  Maximize,
  MousePointer2,
  Music2,
  Scissors,
  SquareSplitHorizontal,
  StretchHorizontal,
  Trash2,
  Type,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import {
  clamp,
  FPS,
  short,
  stop,
  tc,
  type Action,
  type Asset,
  type Clip,
  type Lane,
  type Project,
} from './model.ts'
import { layout, isVideo, isAudio, isText, rows, textRows } from './tracks.ts'
import { Icon, fill } from './ui.tsx'
type Props = {
  message: (m: unknown) => void
  editRegion: () => void
  gaps: () => void
  manage: () => void
  files: Sources
  follow: React.RefObject<(f: number) => void>
  current: () => number
  playing: boolean
  p: Project
  head: number
  selected: string
  picked: string[]
  pick: (keys: string[] | TrackSelection) => void
  group: (undo?: boolean) => void
  seek: (f: number) => void
  select: (s: string) => void
  act: (a: Action, s?: string, f?: number) => void
  split: (id?: string, frame?: number) => void
  remove: (ripple: boolean) => void
  insert: (a: Asset, lane?: Lane, f?: number) => void
  addText: () => void
  mark: () => void
  markerList: () => void
  openNotes: (id?: string) => void
  reviewing: boolean
  previewCache: PreviewCache
  showColor: boolean
  range: { a?: number; b?: number }
  setRange: (r: { a?: number; b?: number }) => void
  dup: () => void
  zoomControl: React.RefObject<{ value: number; set: (n: number) => void }>
  snap: boolean
  toggleSnap: () => void
}
type Handlers = {
  act: Props['act']
  begin: (e: PointerEvent<HTMLElement>, clip: Clip, mode: string) => void
  pointerMove: (e: PointerEvent) => void
  finish: (e: PointerEvent) => void
  clear: () => void
  select: (id: string) => void
  seek: (n: number) => void
}
// Compact clips keep the same accessible, operable DOM element while zoom changes.
// Positions are fractions of the inner lane. Only its width changes during zoom.
const CompactClip = memo(function CompactClip({
  c,
  name,
  picked,
  muted,
  moving,
  base,
  surface,
  tiny,
  events,
}: {
  c: Clip
  name: string
  picked: boolean
  muted: boolean
  moving: boolean
  base: number
  tiny: boolean
  surface?: boolean
  events: React.RefObject<Handlers>
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      title={name}
      aria-label={'클립 ' + name}
      aria-pressed={picked}
      data-clip={c.id}
      data-sequence={c.sequence}
      onDoubleClick={
        c.sequence
          ? (e) => {
              e.stopPropagation()
              events.current.act({ type: 'openSequence', id: c.id })
            }
          : undefined
      }
      data-adjustment={c.adjustment}
      data-label={c.color}
      data-start={c.start}
      data-tiny={tiny || undefined}
      className={
        'clip compact' + (picked ? ' selected' : '') + (muted ? ' muted' : '') + (moving ? ' dragging' : '')
      }
      style={{
        left: (c.start * 100) / base + '%',
        width: surface ? (c.len * 100) / base + '%' : 'max(2px,' + (c.len * 100) / base + '%)',
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          events.current.select(c.id)
          events.current.seek(c.start)
        }
      }}
      onPointerDown={(e) => events.current.begin(e, c, 'move')}
      onPointerMove={(e) => events.current.pointerMove(e)}
      onPointerUp={(e) => events.current.finish(e)}
      onPointerCancel={() => events.current.clear()}
    />
  )
})
type Bucket = { clips: readonly Clip[]; first: number; last: number }
const nothing = new Set<string>()
// Adjacent track selections usually change only the blocks at the edge.
// Fully selected blocks can keep the same props even when the ID set changes.
function pickedBlock(block: Bucket, ids: Set<string>) {
  if (!ids.size) return nothing
  const on = ids.has(block.clips[0].id)
  for (let i = 1; i < block.clips.length; i++) {
    if (ids.has(block.clips[i].id) !== on) return ids
  }
  return on ? (true as const) : nothing
}
// Keep all keyboard and pointer targets in the overview. Rounding a viewport
// to small groups avoids reconciling thousands of unmodified clip components.
function denseRows(sorted: ReadonlyMap<Lane, readonly Clip[]>) {
  const rows = new Map<Lane, { buckets: Bucket[]; max: number }>()
  for (const [lane, list] of sorted) {
    if (list.length < 512) continue
    const buckets: Bucket[] = []
    let max = 0
    for (let i = 0; i < list.length; i += 64) {
      const clips = list.slice(i, i + 64)
      for (const c of clips) max = Math.max(max, c.len)
      buckets.push({ clips, first: clips[0].start, last: stop(clips.at(-1)!) })
    }
    rows.set(lane, { buckets, max })
  }
  return rows
}
const CompactGroup = memo(function CompactGroup({
  block,
  picked,
  muted,
  base,
  byAsset,
  events,
  moving,
  delta,
}: {
  block: Bucket
  picked: Set<string> | true
  muted: boolean
  base: number
  byAsset: ReadonlyMap<string, Asset>
  events: React.RefObject<Handlers>
  moving: Set<string>
  delta: number
}) {
  return block.clips.map((c) => {
    const move = moving.has(c.id)
    return (
      <CompactClip
        key={c.id}
        c={move ? { ...c, start: c.start + delta } : c}
        name={byAsset.get(c.visual?.id || c.asset)?.name || c.text}
        picked={picked === true || picked.has(c.id)}
        muted={muted || !!c.disabled}
        moving={move}
        base={base}
        tiny
        surface
        events={events}
      />
    )
  })
})

function strip(a: Asset, c: Clip, width: number, low: number, high: number) {
  if (a.kind === 'image')
    return <i className="still-strip" style={{ backgroundImage: 'url("' + a.strip + '")', width: '100%' }} />
  const n = Math.ceil(width / 86),
    w = width / n
  const from = Math.max(0, Math.floor(low / w)),
    to = Math.min(n, Math.ceil(high / w))
  return Array.from({ length: Math.max(0, to - from) }, (_, k) => {
    const i = from + k
    const bin = clamp(Math.floor((pictureTime(c, c.offset + (i / n) * c.len) / a.frames) * 8), 0, 7)
    return (
      <i
        key={i}
        style={{
          width: w,
          marginLeft: k === 0 ? from * w : 0,
          backgroundImage: 'url("' + a.strip + '")',
          backgroundPosition: (100 * bin) / 7 + '% center',
        }}
      />
    )
  })
}
// The line shows this placement's own gain, not the waveform of its child mix.
const PlacementCurve = memo(function PlacementCurve({ c }: { c: Clip }) {
  const start = c.offset,
    end = start + c.len
  const frames = new Set([start, end])
  for (const point of c.volume ?? []) if (point.frame > start && point.frame < end) frames.add(point.frame)
  for (const fade of [c.fadeIn, c.fadeOut]) {
    if (!fade || fade.b <= start || fade.a >= end) continue
    const left = Math.max(start, fade.a),
      right = Math.min(end, fade.b)
    for (let i = 0; i <= 32; i++) frames.add(left + ((right - left) * i) / 32)
  }
  const points = [...frames]
    .sort((a, b) => a - b)
    .map((f) => {
      const db = clamp(20 * Math.log10(Math.max(fadeLevel(c, f), 1e-8)) + c.gain, -60, 12)
      return f - start + ',' + (4 + ((12 - db) * 56) / 72).toFixed(2)
    })
  return (
    <svg
      className="placement-curve"
      role="img"
      aria-label="배치 음량 곡선"
      viewBox={'0 0 ' + c.len + ' 64'}
      preserveAspectRatio="none"
    >
      <polyline vectorEffect="non-scaling-stroke" points={points.join(' ')} />
    </svg>
  )
})
const SequenceOverview = memo(function SequenceOverview({ seq, c }: { seq: Sequence; c: Clip }) {
  const rows = new Map(
    [...new Set(seq.clips.map((x) => x.lane))]
      .sort()
      .reverse()
      .map((l, i) => [l, i]),
  )
  const bars: string[] = []
  for (const x of seq.clips) {
    const start = Math.max(c.offset, x.start),
      end = Math.min(c.offset + c.len, stop(x))
    if (end <= start || x.disabled || seq.muted[x.lane]) continue
    bars.push(
      'M' +
        (start - c.offset) +
        ' ' +
        (rows.get(x.lane)! * 10 + 1) +
        'h' +
        Math.max(0.5, end - start - 1) +
        'v8H' +
        (start - c.offset) +
        'Z',
    )
  }
  return (
    <svg
      aria-hidden="true"
      className="sequence-overview"
      viewBox={'0 0 ' + c.len + ' ' + Math.max(10, rows.size * 10)}
      preserveAspectRatio="none"
    >
      <path d={bars.join('')} />
    </svg>
  )
})
// Include silent handles exposed by extending a previously trimmed clip.
function fadeReach(c: Clip, side: 'in' | 'out') {
  const f = side === 'in' ? c.fadeIn : c.fadeOut
  return f ? clamp(side === 'in' ? f.b - c.offset : c.offset + c.len - f.a, 0, c.len) : 0
}
function FadeBand({ c, side }: { c: Clip; side: 'in' | 'out' }) {
  const f = side === 'in' ? c.fadeIn : c.fadeOut
  const length = fadeReach(c, side)
  if (!f || !length) return null
  const start = c.offset + (side === 'in' ? 0 : c.len - length)
  const points = Array.from({ length: 33 }, (_, i) => {
    const frame = start + (length * i) / 32
    const t = (side === 'in' ? frame - f.a : f.b - frame) / (f.b - f.a)
    return (i * 100) / 32 + ',' + (98 - 96 * shapeLevel(t, f.curve)).toFixed(2)
  }).join(' ')
  return (
    <svg
      className={'fade-band ' + side}
      style={{ width: (length * 100) / c.len + '%' }}
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <polygon fill="#06182085" points={'0,0 ' + points + ' 100,0'} />
      <polyline
        vectorEffect="non-scaling-stroke"
        strokeWidth="1.3"
        stroke="#fff"
        fill="none"
        points={points}
      />
    </svg>
  )
}
function FadeHandles({ c, scale, events }: { c: Clip; scale: number; events: React.RefObject<Handlers> }) {
  const width = c.len * scale
  const inset = 17
  const x = (side: 'in' | 'out') => {
    const distance = fadeReach(c, side) * scale
    return clamp(side === 'in' ? distance : width - distance, inset, width - inset)
  }
  const close = Math.abs(x('in') - x('out')) < 22
  return (['in', 'out'] as const).map((side) => {
    const name = side === 'in' ? '페이드 인' : '페이드 아웃'
    const value = fadeReach(c, side)
    const label = name + ' · ' + value + '프레임'
    const set = (n: number) => {
      const frames = clamp(n, 0, c.len)
      if (frames !== value) events.current.act({ type: 'fade', side, id: c.id, frames })
    }
    return (
      <Fragment key={side}>
        <FadeBand c={c} side={side} />
        <span
          role="slider"
          tabIndex={0}
          className={'fade-handle ' + side + (close ? ' near' : '')}
          style={{ left: x(side) }}
          title={label + ' · 끌어서 길이 조절 · 두 번 클릭해 해제'}
          aria-label={'타임라인 ' + name}
          aria-valuemin={0}
          aria-valuemax={c.len}
          aria-valuenow={value}
          aria-valuetext={value + '프레임'}
          onPointerDown={(e) => events.current.begin(e, c, 'fade-' + side)}
          onDoubleClick={(e) => {
            e.stopPropagation()
            set(0)
          }}
          onKeyDown={(e) => {
            if (e.ctrlKey || e.metaKey || e.altKey) return
            const delta = e.shiftKey ? 10 : 1
            const target: Record<string, number> = {
              ArrowRight: value + delta,
              ArrowUp: value + delta,
              ArrowLeft: value - delta,
              ArrowDown: value - delta,
              Home: 0,
              End: c.len,
              Delete: 0,
              Backspace: 0,
            }
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              events.current.clear()
              e.currentTarget.parentElement?.focus({ preventScroll: true })
              return
            }
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              e.stopPropagation()
              return
            }
            if (!Object.hasOwn(target, e.key)) return
            e.preventDefault()
            e.stopPropagation()
            set(target[e.key])
          }}
        />
      </Fragment>
    )
  })
}

// Selection changes should only rebuild the clips whose state actually changed.
// These stable handlers read the latest zoom, snapping and playhead on each gesture.
const DetailedClip = memo(function DetailedClip({
  c,
  actual,
  seq,
  a,
  original,
  sound,
  peaks,
  scale,
  low,
  high,
  isSelected,
  allowFade,
  muted,
  moving,
  isGhost,
  events,
}: {
  c: Clip
  actual: Clip
  seq?: Sequence
  a?: Asset
  original?: Asset
  sound: Clip
  peaks?: number[] | Uint8Array
  scale: number
  low: number
  high: number
  isSelected: boolean
  allowFade: boolean
  muted: boolean
  moving: boolean
  isGhost: boolean
  events: React.RefObject<Handlers>
}) {
  const width = c.len * scale,
    lane = actual.lane
  const I = c.adjustment || c.sequence ? Layers2 : isText(lane) ? Type : isAudio(lane) ? Music2 : Film
  return (
    <div
      role="button"
      tabIndex={0}
      title={
        c.followAudio || c.pinnedMic
          ? (a?.name || '') + ' · 마이크 ' + (original?.hasSound ? original.name : '무음')
          : a?.name || c.text
      }
      aria-label={'클립 ' + (a?.name || c.text)}
      aria-pressed={isSelected}
      data-sequence={c.sequence}
      onDoubleClick={
        c.sequence
          ? (e) => {
              e.stopPropagation()
              events.current.act({ type: 'openSequence', id: c.id })
            }
          : undefined
      }
      data-adjustment={c.adjustment}
      data-label={c.color}
      data-clip={c.id}
      data-start={c.start}
      className={
        'clip ' +
        (isSelected ? 'selected ' : '') +
        (muted || c.disabled ? 'muted ' : '') +
        (moving || isGhost ? 'dragging' : '')
      }
      style={{ left: c.start * scale, width: Math.max(2, width) }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          events.current.select(c.id)
          events.current.seek(c.start)
        }
      }}
      onPointerDown={(e) => events.current.begin(e, actual, 'move')}
      onPointerMove={(e) => events.current.pointerMove(e)}
      onPointerUp={(e) => events.current.finish(e)}
      onPointerCancel={() => events.current.clear()}
    >
      <span className="clip-title">
        {c.group ? <Link2 size={12} /> : <I size={12} />}
        {c.clock && <strong>{rateLabel(c.clock)}</strong>}
        {!c.muted && (c.followAudio || c.pinnedMic) && (
          <strong className="audio-tag" data-mic={sound.asset}>
            {original?.hasSound ? 'MIC ' + (c.rig!.findIndex((x) => x.id === sound.asset) + 1) : '무음'}
          </strong>
        )}
        {!c.muted && c.audioChannels && c.audioChannels !== 'stereo' && (
          <strong className="audio-tag">
            {{ left: 'L', right: 'R', mono: 'L+R', swap: 'R/L' }[c.audioChannels]}
          </strong>
        )}
        {a?.name || c.text}
        {isGhost && (
          <b>
            {c.lane} · {tc(c.start)} · {c.len}f
          </b>
        )}
      </span>
      {seq && <SequenceOverview c={c} seq={seq} />}
      {seq && !c.muted && (c.volume || c.fadeIn || c.fadeOut || c.gain !== 0) && <PlacementCurve c={c} />}
      {!isAudio(lane) && a?.strip && (
        <div className="strip">{strip(a, c, width, low - c.start * scale, high - c.start * scale)}</div>
      )}
      {original && peaks && <Wave asset={original} c={sound} width={width} peaks={peaks} />}
      {allowFade && isSelected && width >= 64 && (original?.hasSound || seq) && c.clock?.from !== 0 && (
        <FadeHandles c={c} scale={scale} events={events} />
      )}
      {c.exit && (
        <i
          className="clip-transition"
          aria-label={transitionNames[c.exit.kind] + ' ' + c.exit.frames + '프레임'}
          style={{ width: Math.min(width, Math.max(10, c.exit.frames * scale * 0.5)) }}
        />
      )}
      {c.motion?.map(
        (k) =>
          k.frame >= c.offset &&
          k.frame < c.offset + c.len && (
            <i
              className="timeline-key"
              key={k.frame}
              style={{ left: clamp((k.frame - c.offset) * scale, 6, width - 6) }}
            />
          ),
      )}
      {['left', 'right'].map((side) => (
        <div
          key={side}
          className={'trim ' + side}
          title="끌어서 다듬기 · ⌘ / Ctrl을 누른 채 끌면 배속 변경"
          onPointerDown={(e) => events.current.begin(e, actual, side)}
        />
      ))}
    </div>
  )
})
type Drag = {
  ids: Set<string>
  min: number
  targets: number[]
  clip: Clip
  mode: string
  x: number
  y: number
  groupIds: string[]
  dirty: boolean
  stretch?: Stretch
  snapshot: Project
  limited?: boolean
  shadow?: Clip
  fade?: { side: 'in' | 'out'; frames: number; inset: number }
}
function RenderedBand({ cache, enabled, scale }: { cache: PreviewCache; enabled: boolean; scale: number }) {
  const status = useSyncExternalStore(cache.subscribe, cache.get)
  if (!status || status.state === 'failed') return null
  const { a, b } = status
  const state = status.state === 'ready' && !enabled ? 'off' : status.state
  const label = state === 'ready' ? '미리 렌더 완료' : state === 'off' ? '원본 재생' : '미리 렌더 진행 중'
  return (
    <i
      className="rendered-band"
      data-state={state}
      role="img"
      aria-label={label + ' ' + tc(a) + ' – ' + tc(b)}
      title={label + ' · ' + tc(a) + ' – ' + tc(b)}
      style={{ left: a * scale, width: Math.max((b - a) * scale, 1) }}
    >
      <i style={{ transform: 'scaleX(' + (status.state === 'rendering' ? status.progress : 1) + ')' }} />
    </i>
  )
}

export function Timeline({
  message,
  editRegion,
  gaps,
  manage,
  files,
  follow,
  current,
  playing,
  p,
  head,
  selected,
  picked,
  pick,
  group,
  seek,
  select,
  act,
  split,
  remove,
  insert,
  addText,
  mark,
  markerList,
  openNotes,
  reviewing,
  previewCache,
  showColor,
  range,
  setRange,
  dup,
  zoomControl,
  snap,
  toggleSnap,
}: Props) {
  const [zoom, setZoom] = useState(1)
  // A keyboard zoom can switch renderers while the selected clip has focus.
  const resumeFocus = useRef<string | undefined>(undefined)
  useLayoutEffect(() => {
    zoomControl.current = {
      value: zoom,
      set: (n) => {
        if (zoom === n) return
        resumeFocus.current = document.activeElement?.closest<HTMLElement>('.clip[data-clip]')?.dataset.clip
        setZoom(n)
      },
    }
    const id = resumeFocus.current
    if (!id) return
    resumeFocus.current = undefined
    const handle = requestAnimationFrame(() => {
      if (document.activeElement === document.body)
        scroll.current
          ?.querySelector<HTMLElement>('[data-clip="' + CSS.escape(id) + '"]')
          ?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(handle)
  }, [zoom, zoomControl])
  const activeIds = useMemo(() => new Set(picked), [picked])
  const [trackDirection, setTrackDirection] = useState<TrackSelection['direction']>()
  const scroll = useRef<HTMLDivElement>(null),
    [viewport, setViewport] = useState(900)
  // Scope the cursor to the hovered clip. Toggling a descendant rule on the
  // entire timeline otherwise recalculates styles on thousands of nodes.
  useLayoutEffect(() => {
    const root = scroll.current
    if (!trackDirection || !root) return
    let hovered: Element | null = null
    function mark(target: Element | null) {
      if (target === hovered) return
      hovered?.removeAttribute('data-track-pointer')
      hovered = target
      if (hovered && trackDirection) hovered.setAttribute('data-track-pointer', trackDirection)
    }
    const over = (e: globalThis.PointerEvent) =>
      mark(e.target instanceof Element ? e.target.closest('.clip,.lane-area') : null)
    const reset = () => mark(null)
    mark(root.querySelector('.clip:hover') ?? root.querySelector('.lane-area:hover'))
    root.addEventListener('pointerover', over)
    root.addEventListener('pointerleave', reset)
    return () => {
      reset()
      root.removeEventListener('pointerover', over)
      root.removeEventListener('pointerleave', reset)
    }
  }, [trackDirection])
  const waveforms = useWaveforms(p.assets, p.clips, files)
  const byAsset = useMemo(() => assetIndex(p.assets), [p.assets])
  const micForWave = useMemo(() => {
    const cache = new WeakMap<Clip, Clip>()
    return (c: Clip) => {
      const angle = micAngle(c)
      if (!angle) return c
      let mic = cache.get(c)
      if (!mic) {
        mic = projectMic(c, byAsset.get(angle.id))
        cache.set(c, mic)
      }
      return mic
    }
  }, [byAsset])

  const [razor, setRazor] = useState(false)
  const [stretch, setStretch] = useState(false)
  const [ghost, setGhost] = useState<Clip>(),
    [guide, setGuide] = useState<number>()
  const indicator = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null),
    latest = useRef<Clip | undefined>(undefined)
  const { byLane: sorted, length } = useMemo(() => timelineIndex(p.clips), [p.clips])
  const dense = useMemo(
    () => (p.clips.length >= 2048 ? denseRows(sorted) : undefined),
    [sorted, p.clips.length],
  )
  const trackLayout = layout(p, sorted.has('V2')),
    showing = rows(trackLayout)
  const base = Math.max(length || 900, 60)
  const column = viewport < 660 ? 80 : 130
  const [scrollX, setScrollX] = useState(0)
  const anchor = useRef<{ position: number; frame: number } | null>(null)
  const baseScale = Math.max(1, viewport - column - 35) / base
  const topZoom = Math.max(5, Math.min(12000, 9 / baseScale))
  const zoomTo = (z: number, position?: number) => {
    const node = scroll.current!
    const local = position ?? clamp(current() * scale - node.scrollLeft, 0, viewport - column)
    anchor.current = { position: local, frame: (node.scrollLeft + local) / scale }
    setZoom(clamp(z, 0.55, topZoom))
  }
  const scale = baseScale * zoom,
    full = Math.max(viewport - column, Math.ceil(base * scale) + 80)
  follow.current = (next) => {
    if (indicator.current) indicator.current.style.transform = 'translate3d(' + next * scale + 'px,0,0)'
    const node = scroll.current
    if (!node || zoom <= 1 || drag.current) return
    const x = next * scale
    if (x < node.scrollLeft || x > node.scrollLeft + viewport - column - 3)
      node.scrollLeft = Math.max(0, x - viewport * 0.25)
  }
  // The scroll event follows layout. Clamp the previous offset immediately so
  // zooming back out cannot briefly unmount every visible keyboard target.
  const visibleX = Math.min(scrollX, Math.max(0, full + column - viewport))
  const low = Math.max(0, visibleX - 150),
    high = visibleX + viewport + 150
  const points = markerIndex(p.markers)
  const visibleMarkers = useMemo(() => markerGroups(points, scale, low, high), [points, scale, low, high])
  const reviewPins = useMemo(() => {
    const notes = p.notes ?? []
    const pins: { note: (typeof notes)[number]; count: number }[] = []
    // Compress neighbours on screen without moving their actual timecodes.
    for (let i = noteIndex(notes, low / scale); i < notes.length && notes[i].frame * scale <= high; i++) {
      const note = notes[i]
      if (note.done || note.frame >= length) continue
      const prev = pins.at(-1)
      if (prev && (note.frame - prev.note.frame) * scale < 15) prev.count++
      else pins.push({ note, count: 1 })
    }
    return pins
  }, [p.notes, low, high, scale, length])
  const visible = (lane: Lane) => {
    const all = sorted.get(lane) || []
    let l = 0,
      r = all.length
    while (l < r) {
      const m = (l + r) >> 1
      if (stop(all[m]) * scale < low) l = m + 1
      else r = m
    }
    const result: Clip[] = []
    for (let i = l; i < all.length && all[i].start * scale <= high; i++) result.push(all[i])
    const active = drag.current?.clip
    if (active?.lane === lane && !result.includes(active)) result.push(active)
    return result
  }
  const secs = full / scale / FPS
  const step =
    [1 / 30, 0.1, 0.25, 0.5, 1, 2, 3, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600].find(
      (t) => t * FPS * scale >= 69,
    ) || 3600
  useEffect(() => {
    const node = scroll.current!,
      observer = new ResizeObserver(() => setViewport(node.clientWidth))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    const node = scroll.current!,
      x = head * scale
    if (anchor.current) {
      node.scrollLeft = anchor.current.frame * scale - anchor.current.position
      anchor.current = null
      setScrollX(node.scrollLeft)
      return
    }
    if (
      !drag.current &&
      zoom > 1 &&
      (x < node.scrollLeft - 1 || x > node.scrollLeft + viewport - column - 3)
    ) {
      node.scrollLeft = Math.max(0, x - viewport * 0.25)
      setScrollX(node.scrollLeft)
    }
  }, [zoom, head, scale, viewport, column])
  useEffect(() => {
    const node = scroll.current!
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      zoomTo(
        zoom * Math.exp(-e.deltaY * 0.008),
        Math.max(0, e.clientX - node.getBoundingClientRect().left - column),
      )
    }
    node.addEventListener('wheel', wheel, { passive: false })
    return () => node.removeEventListener('wheel', wheel)
  })
  const startTick = Math.max(0, Math.floor(low / (step * FPS * scale)))
  const tickCount = Math.max(
    0,
    Math.min(Math.ceil(secs / step), Math.ceil(high / (step * FPS * scale))) - startTick,
  )
  const frame = (clientX: number) =>
    clamp(
      Math.round(
        (clientX - scroll.current!.getBoundingClientRect().left + scroll.current!.scrollLeft - column) /
          scale,
      ),
      0,
      Math.max(length, base),
    )
  function scrub(e: PointerEvent<HTMLElement>) {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    seek(frame(e.clientX))
  }
  function begin(e: PointerEvent<HTMLElement>, clip: Clip, mode: string) {
    if (e.button !== 0) return
    e.stopPropagation()
    if (trackDirection) {
      pick({ direction: trackDirection, clipId: clip.id, lane: e.shiftKey ? clip.lane : undefined })
      setTrackDirection(undefined)
      return
    }
    const groupIds = members(p, [clip.id]).map((c) => c.id)
    const resize = (mode === 'left' || mode === 'right') && !razor && (stretch || e.ctrlKey || e.metaKey)
    if (!resize && (e.shiftKey || e.ctrlKey || e.metaKey)) {
      if (activeIds.has(clip.id)) {
        const remove = new Set(groupIds)
        pick(picked.filter((k) => !remove.has(k)))
      } else pick([...groupIds, ...picked])
      return
    }
    const ids = new Set(activeIds.has(clip.id) && mode === 'move' ? picked : groupIds)
    pick([clip.id, ...ids])
    if (razor) {
      split(clip.id, frame(e.clientX))
      return
    }
    if (p.locks[clip.lane]) return
    let bounds: Stretch | undefined
    if (resize) {
      try {
        bounds = stretchBounds(p, clip, mode === 'left' ? 'left' : 'right')
      } catch (e) {
        message(e)
        return
      }
    }
    const side = mode === 'fade-in' ? 'in' : mode === 'fade-out' ? 'out' : undefined
    if (side) e.currentTarget.focus({ preventScroll: true })
    const frames = side ? fadeReach(clip, side) : 0
    const edge = (side === 'out' ? clip.len - frames : frames) * scale
    drag.current = {
      fade: side ? { side, frames, inset: clamp(edge, 17, clip.len * scale - 17) - edge } : undefined,
      stretch: bounds,
      snapshot: p,
      clip,
      ids,
      min: clip.start,
      targets: [],
      mode,
      x: e.clientX,
      y: e.clientY,
      groupIds,
      dirty: false,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function pointerMove(e: PointerEvent) {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x,
      dy = e.clientY - d.y
    if (!d.dirty && Math.abs(dx) < 3 && (d.mode !== 'move' || Math.abs(dy) < 4)) return
    if (!d.dirty) {
      d.dirty = true
      d.targets.push(0)
      for (const c of p.clips) {
        if (d.ids.has(c.id)) d.min = Math.min(c.start, d.min)
        else d.targets.push(c.start, stop(c))
      }
      d.targets.sort((a, b) => a - b)
    }
    if (d.fade) {
      const { side, frames, inset } = d.fade,
        c = d.clip
      const offset = (dx + inset) / scale,
        edge = side === 'in' ? c.start + frames : stop(c) - frames
      const match =
        snap && !e.altKey ? snapOffset(d.targets, [edge], offset, current(), 8 / scale, points) : undefined
      const reach = frames + (side === 'in' ? 1 : -1) * (match?.delta ?? Math.round(offset))
      const value = clamp(reach, 0, c.len)
      const line = reach === value ? match?.frame : undefined
      if (latest.current && fadeReach(latest.current, side) === value && guide === line) return
      const preview =
        value === frames ? c : { ...c, ...setFade(c, { type: 'fade', side, id: c.id, frames: value }) }
      setGuide(line)
      latest.current = preview
      setGhost(preview)
      return
    }
    const c = d.clip,
      src = c.sequence ? p.sequences?.find((x) => x.id === c.sequence) : byAsset.get(c.asset)
    const row =
      d.mode === 'move' && d.ids.size === 1
        ? document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-lane]')?.getAttribute('data-lane')
        : undefined
    const vertical = d.mode === 'move' && (e.shiftKey || (Math.abs(dx) <= 6 && Math.abs(dy) >= 8))
    let delta = vertical ? 0 : Math.round(dx / scale)
    let align: number | undefined
    if (snap && !e.altKey && !vertical) {
      const edges = d.mode === 'left' ? [c.start] : d.mode === 'right' ? [stop(c)] : [c.start, stop(c)]
      // Compare raw pointer distance. At maximum zoom a whole frame can
      // be wider than the snap radius, so round only an unsnapped move.
      const hit = snapOffset(d.targets, edges, dx / scale, current(), 8 / scale, points)
      if (hit) {
        align = hit.frame
        delta = hit.delta
      }
    }
    let g = { ...c }
    if (d.stretch) {
      const wanted = c.len + (d.mode === 'left' ? -delta : delta)
      const frames = clamp(wanted, d.stretch.min, d.stretch.max)
      const limited = wanted !== frames
      if (limited) align = undefined
      if (latest.current?.len === frames && d.limited === limited && guide === align) return
      d.limited = limited
      g = stretchGhost(c, d.stretch, frames)
      if (d.stretch.partner) d.shadow = stretchGhost(d.stretch.partner, d.stretch, frames)
    } else if (d.mode === 'left') {
      const off = clamp(delta, -Math.min(c.start, src ? c.offset : c.start), c.len - 1)
      g.start += off
      g.offset = src ? c.offset + off : 0
      g.len -= off
    } else if (d.mode === 'right')
      g.len = clamp(
        c.len + delta,
        1,
        src && (!('kind' in src) || src.kind !== 'image')
          ? (c.clock?.duration ?? src.frames) - c.offset
          : 1e6,
      )
    else {
      g.start = c.start + Math.max(-d.min, delta)
      if (
        (isVideo(c.lane) && isVideo(row)) ||
        (isAudio(c.lane) && isAudio(row)) ||
        (isText(c.lane) && isText(row))
      )
        g.lane = row
    }
    setGuide(align)
    setGhost(g)
    latest.current = g
  }
  const clear = () => {
    drag.current = null
    latest.current = undefined
    setGhost(undefined)
    setGuide(undefined)
  }
  function finish(e: PointerEvent) {
    const d = drag.current,
      g = latest.current
    clear()
    if (!d) return
    if (d.fade) {
      if (d.dirty && g) {
        if (d.snapshot !== p) {
          message('프로젝트가 변경되어 페이드 조절을 취소했습니다.')
          return
        }
        const side = d.fade.side,
          frames = fadeReach(g, side)
        if (frames !== d.fade.frames) act({ type: 'fade', side, frames, id: g.id })
      }
      return
    }
    if (d.dirty && g && g.lane === d.clip.lane && g.start === d.clip.start && g.len === d.clip.len) return
    if (d.dirty && g && d.stretch) {
      if (d.snapshot !== p) {
        message('프로젝트가 변경되어 속도 조절을 취소했습니다.')
        return
      }
      act(stretchAction(d.clip, d.stretch, g.len))
    } else if (d.dirty && g && d.mode === 'move' && d.ids.size > 1) {
      if (g.start !== d.clip.start) act({ type: 'move', ids: [...d.ids], delta: g.start - d.clip.start })
    } else if (d.dirty && g)
      act({ type: 'change', id: g.id, patch: { start: g.start, len: g.len, offset: g.offset, lane: g.lane } })
    else if (d.mode === 'move') {
      if (d.ids.size > d.groupIds.length) pick(d.groupIds)
      if (!playing) seek(clamp(frame(e.clientX), d.clip.start, stop(d.clip) - 1))
    }
  }
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (
        !(e.target instanceof Element) ||
        e.isComposing ||
        e.target.closest('input,textarea,select,[contenteditable]') ||
        document.querySelector('dialog[open]')
      )
        return
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.code === 'KeyY' && !e.shiftKey) {
          setStretch(true)
          setTrackDirection(undefined)
          setRazor(false)
        }
        if (e.code === 'KeyA') {
          setStretch(false)
          setTrackDirection(e.shiftKey ? 'backward' : 'forward')
          setRazor(false)
        }
        if (e.code === 'KeyC' && !e.shiftKey) {
          setStretch(false)
          setRazor(true)
          setTrackDirection(undefined)
        }
      }
      if (e.key === 'Escape' || (e.code === 'KeyV' && !e.ctrlKey && !e.metaKey)) {
        setTrackDirection(undefined)
        setStretch(false)
        clear()
        setRazor(false)
      }
    }
    window.addEventListener('keydown', listener)
    window.addEventListener('blur', clear)
    return () => {
      window.removeEventListener('keydown', listener)
      window.removeEventListener('blur', clear)
    }
  }, [])
  const events = useRef<Handlers>({ begin, pointerMove, finish, clear, select, seek, act })
  useLayoutEffect(() => {
    events.current = { begin, pointerMove, finish, clear, select, seek, act }
  })
  const hasSelection = !!selected
  const active = drag.current
  const fading = active?.fade?.side
  const resizing = active?.stretch
  const edgeX =
    ghost && resizing ? column + (resizing.edge === 'left' ? ghost.start : stop(ghost)) * scale - scrollX : 0
  return (
    <section
      className="timeline panel"
      data-track-select={trackDirection}
      style={{ '--column': column + 'px' } as React.CSSProperties}
    >
      <div className="tools">
        <Icon
          icon={MousePointer2}
          label="선택 도구 (V)"
          active={!razor && !trackDirection && !stretch}
          onClick={() => {
            setRazor(false)
            setTrackDirection(undefined)
            setStretch(false)
          }}
        />
        <Icon icon={Scissors} label="분할 (S)" disabled={!length} onClick={() => split()} />
        <Icon
          icon={SquareSplitHorizontal}
          label="칼날 도구"
          active={razor}
          onClick={() => {
            setStretch(false)
            setRazor(!razor)
            setTrackDirection(undefined)
          }}
        />
        <Icon
          icon={Gauge}
          label="속도 조절 도구 (Y) · 클립 끝 끌기"
          active={stretch}
          onClick={() => {
            setStretch(!stretch)
            setTrackDirection(undefined)
            setRazor(false)
          }}
        />
        <Icon
          icon={ChevronsRight}
          label="이후 클립 선택 (A · Shift로 한 트랙)"
          active={trackDirection === 'forward'}
          onClick={() => {
            setStretch(false)
            setTrackDirection(trackDirection === 'forward' ? undefined : 'forward')
            setRazor(false)
          }}
        />
        <Icon
          icon={ChevronsLeft}
          label="이전 클립 선택 (Shift+A · Shift로 한 트랙)"
          active={trackDirection === 'backward'}
          onClick={() => {
            setStretch(false)
            setTrackDirection(trackDirection === 'backward' ? undefined : 'backward')
            setRazor(false)
          }}
        />
        <Icon icon={Copy} label="클립 복제" disabled={!hasSelection} onClick={dup} />
        <Icon icon={Trash2} label="삭제 (Delete)" disabled={!hasSelection} onClick={() => remove(false)} />
        <Icon
          icon={StretchHorizontal}
          label="리플 삭제 (Shift+Delete)"
          disabled={!hasSelection && range.b === undefined}
          onClick={() => remove(true)}
        />
        <i />
        <Icon icon={Link2} label="그룹 만들기" disabled={picked.length < 2} onClick={() => group()} />
        <Icon
          icon={Unlink2}
          label="그룹 해제"
          disabled={!p.clips.some((c) => activeIds.has(c.id) && c.group)}
          onClick={() => group(true)}
        />
        <i />
        <Icon icon={Magnet} label="스냅 (N)" active={snap} onClick={toggleSnap} />
        <Icon icon={MapPin} label="마커 (M)" onClick={mark} />
        <Icon icon={ListOrdered} label="마커 목록 (Alt+M)" onClick={markerList} />
        <Icon
          icon={MessageSquareText}
          label="검토 메모 (R)"
          active={reviewing}
          onClick={() => openNotes()}
          className={p.notes?.some((n) => !n.done) ? 'has-open-notes' : ''}
        />
        <Icon icon={Type} label="자막 추가 (T)" onClick={addText} />
        <Icon icon={FoldHorizontal} label="빈 구간 닫기 (Alt+G)" onClick={gaps} disabled={!length} />
        <Icon icon={Layers2} label="트랙 관리" onClick={manage} />
        <i />
        <Icon
          icon={ArrowLeftToLine}
          label="인 지점 (I)"
          active={range.a !== undefined}
          onClick={() => setRange({ ...range, a: range.a === current() ? undefined : current() })}
        />
        <Icon
          icon={ArrowRightToLine}
          label="아웃 지점 (O)"
          active={range.b !== undefined}
          onClick={() => setRange({ ...range, b: range.b === current() ? undefined : current() })}
        />
        {range.a !== undefined && range.b !== undefined && (
          <>
            <button className="zone-open" onClick={editRegion} title="구간 편집 · 들어내기 또는 리플 삭제">
              구간 편집
            </button>
            <button className="range-label" title="구간 해제" onClick={() => setRange({})}>
              {tc(range.a)} – {tc(range.b)} ×
            </button>
          </>
        )}
        <div className="zoom right">
          <Icon icon={ZoomOut} label="축소 (-)" onClick={() => zoomTo(zoom / 1.4)} />
          <input
            type="range"
            aria-label="타임라인 확대"
            min={Math.log(0.55)}
            max={Math.log(topZoom)}
            step="any"
            value={Math.log(zoom)}
            onChange={(e) => zoomTo(Math.exp(+e.target.value))}
            style={fill((Math.log(zoom / 0.55) / Math.log(topZoom / 0.55)) * 100)}
          />
          <Icon icon={ZoomIn} label="확대 (+)" onClick={() => zoomTo(zoom * 1.4)} />
          <i />
          <Icon
            icon={Maximize}
            label="전체 구간 맞춤 (Shift+Z)"
            onClick={() => {
              setZoom(1)
              scroll.current!.scrollLeft = 0
            }}
          />
        </div>
      </div>
      {fading && ghost && (
        <div
          className="stretch-status"
          role="status"
          style={{
            left: clamp(
              column +
                (fading === 'in'
                  ? ghost.start + fadeReach(ghost, fading)
                  : stop(ghost) - fadeReach(ghost, fading)) *
                  scale -
                scrollX,
              Math.min(viewport * 0.5, 140),
              Math.max(viewport * 0.5, viewport - 140),
            ),
          }}
        >
          <strong>{fading === 'in' ? '페이드 인' : '페이드 아웃'}</strong>
          <time>{tc(fadeReach(ghost, fading))}</time>
          <span>{fadeReach(ghost, fading)}f</span>
          <span>{fadeNames[(fading === 'in' ? ghost.fadeIn : ghost.fadeOut)?.curve ?? 'linear']}</span>
        </div>
      )}
      {resizing && ghost && (
        <div
          className={'stretch-status' + (active.limited ? ' limited' : '')}
          role="status"
          style={{
            left: clamp(edgeX, Math.min(viewport * 0.5, 140), Math.max(viewport * 0.5, viewport - 140)),
          }}
        >
          <Gauge size={15} />
          <strong>{ghost.clock ? rateLabel(ghost.clock) : '100%'}</strong>
          <time>{tc(ghost.len)}</time>
          <span>{ghost.len}f</span>
          {resizing.partner && (
            <span>
              {ghost.lane}+{resizing.partner.lane}
            </span>
          )}
          {active.limited ? (
            <b>{resizing.max === ghost.len && ghost.len === resizing.room ? '공간 한도' : '속도 한도'}</b>
          ) : active.clip.clock?.from !== active.clip.clock?.to ? (
            <b>고정 속도</b>
          ) : null}
        </div>
      )}
      <div className="timeline-scroll" ref={scroll} onScroll={(e) => setScrollX(e.currentTarget.scrollLeft)}>
        <div
          className={'tracks ' + (razor ? 'razor' : stretch ? 'stretching' : '')}
          style={{
            width: full + column,
            minHeight: Math.max(
              210,
              83 +
                (textRows(trackLayout).length - 1) * 38 +
                trackLayout.order.reduce((h, l) => h + (isAudio(l) ? 48 : 54), 0),
            ),
            gridTemplateRows:
              '34px ' +
              (showing.length > 3
                ? 'minmax(38px,.7fr) '.repeat(textRows(trackLayout).length) +
                  trackLayout.order
                    .map((l) => (isAudio(l) ? 'minmax(48px,1fr)' : 'minmax(54px,1fr)'))
                    .join(' ')
                : 'minmax(41px,.67fr) minmax(68px,1.25fr) minmax(54px,1fr)'),
          }}
        >
          <div className="ruler-row">
            <div className="track-label">
              <span className="rate">{FPS} fps</span>
            </div>
            <div
              className={reviewPins.length ? 'ruler has-notes' : 'ruler'}
              aria-label="시간 눈금"
              data-testid="ruler"
              onPointerDown={scrub}
              onPointerMove={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId)) seek(frame(e.clientX))
              }}
              style={{ backgroundSize: (step * FPS * scale) / 5 + 'px 5px' }}
            >
              {Array.from({ length: tickCount }, (_, k) => startTick + k).map((i) => (
                <span key={i} style={{ left: i * step * FPS * scale }}>
                  {step >= 1 ? short(i * step * FPS) : tc(Math.round(i * step * FPS)).slice(3)}
                </span>
              ))}
              <RenderedBand cache={previewCache} enabled={showColor} scale={scale} />
              {reviewPins.map(({ note, count }) => (
                <button
                  key={note.id}
                  className="review-pin"
                  data-kind={note.kind}
                  style={{ left: Math.max(7, note.frame * scale) }}
                  title={
                    noteLabels[note.kind] +
                    ' · ' +
                    tc(note.frame) +
                    ' · ' +
                    note.text +
                    (count > 1 ? ' 외 ' + (count - 1) + '개' : '')
                  }
                  aria-label={'검토 메모 ' + tc(note.frame) + (count > 1 ? ' 주변 ' + count + '개' : '')}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => openNotes(note.id)}
                >
                  {count > 1 ? (count > 9 ? '9+' : count) : ''}
                </button>
              ))}
              {visibleMarkers.map(({ frame: n, count, last }) => (
                <button
                  key={n}
                  style={{ left: n * scale }}
                  className="marker"
                  data-count={count}
                  data-frame={n}
                  title={
                    count === 1
                      ? '마커 ' + tc(n)
                      : '마커 ' +
                        count +
                        '개 · ' +
                        tc(n) +
                        ' ~ ' +
                        tc(last) +
                        ' · 첫 지점으로 이동 · Shift+↑/↓로 한 개씩 이동'
                  }
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => seek(n)}
                />
              ))}
            </div>
          </div>
          {showing.map((lane) => {
            const I = isText(lane) ? Type : isAudio(lane) ? Music2 : Film
            const name = trackLayout.names[lane]
            const row = dense?.get(lane)
            const small = row && row.max * scale < 4 ? row.buckets : undefined
            // Scale a fixed-width strip while all clips are too small for borders or labels.
            const natural = small && row ? Math.min(4096 / base, 4 / row.max) : scale
            return (
              <div
                className={
                  'lane ' +
                  lane +
                  (isAudio(lane) ? ' sound-lane' : isText(lane) ? ' text-lane' : '') +
                  (ghost?.lane === lane && drag.current?.clip.lane !== lane ? ' drag-target' : '')
                }
                key={lane}
                data-lane={lane}
              >
                <div className="track-label">
                  <I size={16} />
                  <b title={name || (isText(lane) ? '텍스트' : isAudio(lane) ? '오디오' : '영상')}>
                    {lane}
                    {name && <small>{name}</small>}
                  </b>
                  <Icon
                    icon={p.locks[lane] ? Lock : LockOpen}
                    size={14}
                    label={lane + ' 잠금'}
                    active={!!p.locks[lane]}
                    className="right"
                    onClick={() => act({ type: 'lock', lane })}
                  />
                  <Icon
                    icon={isAudio(lane) ? (p.muted[lane] ? VolumeX : Volume2) : p.muted[lane] ? EyeOff : Eye}
                    label={lane + ' 켜기/끄기'}
                    size={15}
                    active={!!p.muted[lane]}
                    onClick={() => act({ type: 'mute', lane })}
                  />
                </div>
                <div
                  className={'lane-area ' + (p.locks[lane] ? 'locked' : '')}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    const asset = p.assets.find((a) => a.id === e.dataTransfer.getData('framecut-asset'))
                    if (asset) {
                      e.preventDefault()
                      e.stopPropagation()
                      insert(asset, lane, frame(e.clientX))
                    }
                  }}
                  onPointerDown={(e) => {
                    if (trackDirection && e.button === 0) {
                      pick({
                        direction: trackDirection,
                        frame: frame(e.clientX),
                        lane: e.shiftKey ? lane : undefined,
                      })
                      setTrackDirection(undefined)
                      return
                    }
                    select('')
                    scrub(e)
                  }}
                  onPointerMove={(e) => {
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) seek(frame(e.clientX))
                  }}
                >
                  <div
                    className="clip-layer"
                    style={{
                      width: (small && ghost ? Math.max(base, stop(ghost)) : base) * scale,
                      overflow: small ? 'clip' : undefined,
                    }}
                  >
                    {ghost?.lane === lane && drag.current?.clip.lane !== lane && (
                      <div
                        className="drop-outline"
                        style={{ left: ghost.start * scale, width: ghost.len * scale }}
                      />
                    )}
                    {small ? (
                      <div
                        className="compact-surface"
                        style={{ width: base * natural, transform: `scaleX(${scale / natural})` }}
                      >
                        {small.map((block) => {
                          const outside = block.last * scale < low || block.first * scale > high
                          if (outside && !(active && block.clips.includes(active.clip))) return null
                          const selected = pickedBlock(block, activeIds)
                          const move = selected !== nothing && active?.mode === 'move' && ghost
                          return (
                            <CompactGroup
                              key={block.first}
                              block={block}
                              picked={selected}
                              muted={!!p.muted[lane]}
                              base={base}
                              byAsset={byAsset}
                              events={events}
                              moving={move ? active.ids : nothing}
                              delta={move ? move.start - active.clip.start : 0}
                            />
                          )
                        })}
                      </div>
                    ) : (
                      visible(lane).map((actual) => {
                        const moving =
                          ghost && drag.current?.mode === 'move' && drag.current.ids.has(actual.id)
                        const c =
                          ghost?.id === actual.id
                            ? ghost
                            : active?.shadow?.id === actual.id
                              ? active.shadow
                              : moving && ghost && drag.current
                                ? { ...actual, start: actual.start + ghost.start - drag.current.clip.start }
                                : actual
                        if (actual.lane !== lane) return null
                        const a = byAsset.get(c.visual?.id || c.asset),
                          width = c.len * scale
                        if (width < 28 && !(ghost?.id === actual.id && actual.len * scale >= 28))
                          return (
                            <CompactClip
                              key={c.id}
                              c={c}
                              name={a?.name || c.text}
                              picked={activeIds.has(c.id)}
                              muted={!!(p.muted[lane] || c.disabled)}
                              moving={!!(moving || ghost?.id === c.id)}
                              base={base}
                              tiny={width < 4}
                              events={events}
                            />
                          )
                        const sound = micForWave(c)
                        const original = c.visual ? byAsset.get(sound.asset) : a
                        const envelope = waveforms.get(sound.asset)
                        const sourceWave =
                          c.audioChannels && c.audioChannels !== 'swap' && c.audioChannels !== 'stereo'
                            ? envelope?.[c.audioChannels]
                            : undefined
                        const peaks = sourceWave || original?.peaks || envelope?.stereo
                        return (
                          <DetailedClip
                            key={c.id}
                            c={c}
                            actual={actual}
                            seq={c.sequence ? p.sequences?.find((s) => s.id === c.sequence) : undefined}
                            a={a}
                            sound={sound}
                            original={original}
                            peaks={peaks}
                            scale={scale}
                            low={low}
                            high={high}
                            isSelected={activeIds.has(c.id)}
                            allowFade={
                              !p.locks[lane] && !razor && !stretch && !trackDirection && activeIds.size === 1
                            }
                            muted={!!p.muted[lane]}
                            moving={!!moving}
                            isGhost={ghost?.id === c.id || active?.shadow?.id === actual.id}
                            events={events}
                          />
                        )
                      })
                    )}
                  </div>
                </div>
              </div>
            )
          })}
          <div
            ref={indicator}
            className="head"
            style={{ left: column, transform: 'translate3d(' + head * scale + 'px,0,0)' }}
          />
          {range.a !== undefined && (
            <div
              className="region"
              style={{
                left: column + scale * range.a,
                width: Math.max(1, scale * ((range.b ?? range.a) - range.a)),
              }}
            />
          )}
          {guide !== undefined && <div className="snap-guide" style={{ left: column + guide * scale }} />}
        </div>
      </div>
    </section>
  )
}
