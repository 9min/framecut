import { useCallback, type PointerEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Plus,
  Undo2,
  Redo2,
  X,
  AudioLines,
  Headphones,
  VolumeX,
  Scissors,
  SkipBack,
  SkipForward,
} from 'lucide-react'
import { cameraFrame, calibrate, type Angle } from './camera-time.ts'
import { alignCamera } from './analyze.ts'
import type { CameraAlignment } from './sync-drift.ts'
import { Modal, Icon, NumberBox, fill } from './ui.tsx'
import { clamp, tc, type Project, type Clip } from './model.ts'
import { listenGrid, listenOptions } from './camera-listen.ts'
import { Monitor } from './playback.ts'
import type { Bank } from './media.ts'
import {
  activeCamera,
  cutIndex,
  switchBounds,
  moveSwitch,
  cameraGrid,
  cameraRun,
  cutCameras,
  switchAt,
  type CameraEdit,
  type Switch,
} from './multicam.ts'
import './multicam.css'

type History = { cuts: Switch[]; frame?: number }
type Drag = {
  from: number
  index: number
  frame: number
  before: number
  pointer: number
  dx: number
  width: number
  min: number
  max: number
}
export function Multicam({
  p,
  c,
  head,
  bank,
  apply,
  close,
}: {
  p: Project
  c: Clip
  head: number
  bank: Bank
  apply: (a: CameraEdit, id: string, f: number) => void
  close: () => void
}) {
  const session = useMemo(() => cameraRun(p, c), [p, c])
  const { first, end } = session
  const [angles, setAngles] = useState(session.angles)
  const [adjust, selectAdjust] = useState<number>()
  const [cuts, setCuts] = useState(session.cuts)
  const job = useRef<AbortController | null>(null)
  const [sync, setSync] = useState<{
    i: number
    progress?: number
    result?: CameraAlignment
    error?: string
  }>()
  useEffect(() => {
    setSync(undefined)
    return () => {
      job.current?.abort()
      job.current = null
    }
  }, [angles])
  const undo = useRef<History[]>([])
  const redo = useRef<History[]>([])
  const [replace, setReplace] = useState(false)
  const [drag, setDrag] = useState<Drag>()
  const assets = useMemo(() => new Map(p.assets.map((a) => [a.id, a])), [p.assets])
  const labels = useMemo(() => angles.map((a) => assets.get(a.id)!.name), [angles, assets])
  const [position, setPosition] = useState(head >= first.start && head < end ? head : first.start)
  const [playing, setPlaying] = useState(false)
  const [error, setError] = useState('')
  const screen = useRef<HTMLCanvasElement>(null)
  const monitor = useMemo(() => {
    const m = new Monitor()
    m.bank = bank
    return m
  }, [bank])
  const available = useMemo(
    () => p.assets.filter((a) => a.kind === 'video' && !angles.some((angle) => angle.id === a.id)),
    [p.assets, angles],
  )
  const stacked = angles.length === 2 && !available.length
  const grid = useMemo(() => cameraGrid(p, first, end, angles, stacked), [p, first, end, angles, stacked])
  const options = useMemo(() => listenOptions(p, first, end, angles), [p, first, end, angles])
  const pinned = angles.findIndex((x) => x.id === first.pinnedMic) + 1
  const [mic, setMic] = useState(first.followAudio ? -1 : pinned || 1)
  const solo = mic > 0 && !options[mic - 1]?.span ? (options[0]?.span ? 1 : 0) : mic
  const previewCuts = solo === -1 ? cuts : undefined
  const sound = useMemo(
    () => listenGrid(grid, first, end, angles, solo, previewCuts),
    [grid, first, end, angles, solo, previewCuts],
  )
  const listening = useRef<Project | undefined>(undefined)
  const current = drag?.index ?? cutIndex(cuts, position)
  const camera = cuts[current].camera
  const incoming = useMemo(() => p.clips.find((x) => x.exit?.target === first.id)?.exit?.frames, [p, first])
  const outgoing = session.run.at(-1)?.exit?.frames
  const bounds = useCallback(
    (index: number) => switchBounds(cuts, index, first, end, angles, assets, incoming, outgoing),
    [cuts, first, end, angles, assets, incoming, outgoing],
  )
  const range = bounds(current)
  const op = useMemo<CameraEdit>(() => ({ type: 'multicam', id: c.id, angles, cuts }), [c, angles, cuts])
  const issue = useMemo(() => {
    try {
      cutCameras(p, c, op)
      return ''
    } catch (e) {
      return (e as Error).message
    }
  }, [p, c, op])
  function paint(f: number) {
    const number = drag ? cuts[drag.index].camera : activeCamera(cuts, f)
    const i = (number - 1) * (stacked ? 2 : 1)
    const canvas = screen.current
    if (!monitor.canvas || !canvas) return
    canvas
      .getContext('2d', { alpha: false })
      ?.drawImage(monitor.canvas, 480 * (i % 2), 270 * Math.floor(i / 2), 480, 270, 0, 0, 480, 270)
    canvas.dataset.camera = String(number)
    canvas.dataset.position = String(f)
  }
  monitor.onReady = (f) => {
    paint(f)
    setPosition(f)
  }
  monitor.onEnd = () => setPlaying(false)
  monitor.onError = (message) => {
    setPlaying(false)
    setError(message)
  }
  useLayoutEffect(() => {
    const actual = monitor.canvas?.dataset.frame
    if (actual !== undefined) paint(Number(actual))
  }, [cuts, drag])
  useEffect(() => {
    setError('')
    listening.current = sound
    if (playing) void monitor.play(sound, position >= end - 1 ? first.start : position, end)
    else monitor.seek(grid, position)
    return () => monitor.halt()
  }, [monitor, grid, playing, playing ? 0 : position])
  useEffect(() => {
    // A pending selection during startup is picked up on the first frame.
    if (playing && listening.current !== sound && monitor.revise(sound)) listening.current = sound
  }, [monitor, playing, sound, position])
  useEffect(
    () => () => {
      void monitor.audio?.close()
    },
    [monitor],
  )
  async function measure(i: number, drift = false) {
    setPlaying(false)
    job.current?.abort()
    const controller = new AbortController()
    job.current = controller
    setSync({ i, progress: 0 })
    try {
      const result = await alignCamera(
        p,
        bank.files,
        first.asset,
        angles[i],
        { a: first.offset, b: first.offset + end - first.start },
        first.offset + position - first.start,
        drift,
        controller.signal,
        (progress) => setSync({ i, progress }),
      )
      if (!controller.signal.aborted) setSync({ i, result })
    } catch (e) {
      if (!controller.signal.aborted) setSync({ i, error: (e as Error).message })
    } finally {
      if (job.current === controller) job.current = null
    }
  }
  const seek = useCallback(
    (f: number) => {
      setPlaying(false)
      setPosition(clamp(f, first.start, end - 1))
    },
    [first.start, end],
  )
  function write(next: Switch[], frame?: number) {
    if (
      next === cuts ||
      (next.length === cuts.length &&
        next.every((x, i) => x.frame === cuts[i].frame && x.camera === cuts[i].camera))
    )
      return
    if (undo.current.length === 100) undo.current.shift()
    undo.current.push({ cuts, frame })
    redo.current = []
    setCuts(next)
  }
  function choose(i: number, whole = false) {
    const angle = angles[i]
    if (!angle) return
    const at = playing ? Number(monitor.canvas?.dataset.frame ?? position) : position
    const pos = cameraFrame(angle, first.offset + at - first.start)
    if (pos < 0 || pos >= assets.get(angle.id)!.frames) return
    const frame = whole || replace ? cuts[cutIndex(cuts, at)].frame : at
    write(switchAt(cuts, frame, i + 1))
  }
  function drop() {
    if (current > 0) write(switchAt(cuts, cuts[current].frame, cuts[current - 1].camera))
  }
  function revert(forward = false) {
    const prev = (forward ? redo : undo).current.pop()
    if (!prev) return
    const dest = forward ? undo : redo
    dest.current.push({ cuts, frame: prev.frame === undefined ? undefined : position })
    setCuts(prev.cuts)
    if (prev.frame !== undefined) seek(prev.frame)
  }
  function roll(delta: number) {
    if (!range) return
    const at = cuts[current].frame
    const frame = clamp(at + delta, range.min, range.max)
    if (at === frame) return
    write(moveSwitch(cuts, end, current, frame), at)
    seek(frame)
  }
  function visit(offset: number) {
    const cut = cuts[current + offset]
    if (cut) seek(cut.frame)
  }
  // Keep a few neighbouring shots visible when crossing a page during playback.
  // Pin the portion being edited throughout a drag, even at its outer edges.
  const from = drag?.from ?? clamp(Math.floor(current / 32) * 32 - 4, 0, Math.max(0, cuts.length - 40))
  const until = Math.min(from + 40, cuts.length)
  const left = cuts[from].frame
  const right = cuts[until]?.frame ?? end
  const visible = useMemo(() => {
    const list = cuts.slice(from, until)
    if (drag) list[drag.index - from] = { ...cuts[drag.index], frame: drag.frame }
    return list
  }, [cuts, from, until, drag])
  const atPercent = useCallback((f: number) => (100 * (f - left)) / (right - left) + '%', [left, right])
  const strip = useMemo(
    () =>
      visible.map(({ frame, camera }, i) => (
        <button
          key={i + from}
          aria-label={tc(frame) + ' ' + camera + '번 컷으로 이동'}
          title={tc(frame) + ' · ' + labels[camera - 1]}
          aria-current={i + from === current}
          style={{ width: (100 * ((visible[i + 1]?.frame ?? right) - frame)) / (right - left) + '%' }}
          onClick={() => seek(frame)}
        >
          {camera}
        </button>
      )),
    [visible, labels, current, from, left, right, seek],
  )
  const handles = useMemo(
    () =>
      visible.map(
        ({ frame }, i) =>
          i > 0 && (
            <span
              key={i + from}
              data-edge={i + from}
              aria-hidden
              className="cam-edge"
              style={{ left: atPercent(frame) }}
              title={tc(frame) + ' · 드래그로 전환점 이동'}
            />
          ),
      ),
    [visible, from, atPercent],
  )
  function grab(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || drag || !e.isPrimary) return
    const index = Number((e.target as HTMLElement).dataset.edge)
    if (!index) return
    const limits = bounds(index)
    if (!limits) return
    e.preventDefault()
    const frame = cuts[index].frame
    const width = e.currentTarget.getBoundingClientRect().width
    e.currentTarget.setPointerCapture(e.pointerId)
    setDrag({ from, index, frame, before: position, width, pointer: e.pointerId, dx: e.clientX, ...limits })
    seek(frame)
  }
  function move(e: PointerEvent<HTMLDivElement>, finish = false) {
    if (!drag || e.pointerId !== drag.pointer) return
    const { index, min, max, dx, width } = drag
    const frame = clamp(cuts[index].frame + Math.round(((e.clientX - dx) * (right - left)) / width), min, max)
    if (finish) {
      setDrag(undefined)
      write(moveSwitch(cuts, end, index, frame), cuts[index].frame)
    } else if (frame !== drag.frame) setDrag({ ...drag, frame })
    seek(frame)
  }
  function cancelDrag() {
    if (!drag) return
    setDrag(undefined)
    seek(drag.before)
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (drag) {
        if (e.key === 'Escape') cancelDrag()
        e.preventDefault()
        return
      }
      const tag = (e.target as HTMLElement)?.tagName
      if (
        e.altKey &&
        !e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        (tag !== 'INPUT' || (e.target as HTMLInputElement).type === 'range') &&
        tag !== 'SELECT' &&
        /^Digit[0-4]$/.test(e.code)
      ) {
        const number = Number(e.code.slice(5))
        if (!number || options[number - 1]?.span) setMic(number)
        e.preventDefault()
        return
      }
      if (
        e.altKey ||
        tag === 'SELECT' ||
        (tag === 'INPUT' && (e.target as HTMLInputElement).type === 'number')
      )
        return
      if (e.metaKey || e.ctrlKey) {
        if (e.code !== 'KeyZ') return
        revert(e.shiftKey)
      } else if (/^Digit[1-4]$/.test(e.code) || /^[1-4]$/.test(e.key)) {
        if (!e.repeat) choose(Number(e.code.startsWith('Digit') ? e.code.slice(5) : e.key) - 1, e.shiftKey)
      } else if (e.code === 'BracketLeft' || e.code === 'BracketRight') {
        roll((e.code === 'BracketRight' ? 1 : -1) * (e.shiftKey ? 5 : 1))
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        visit(e.key === 'ArrowUp' ? -1 : 1)
      } else if (e.code === 'Space') {
        if (!e.repeat) setPlaying(!playing)
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft')
        seek(position + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 10 : 1))
      else if (e.key === 'Backspace' || e.key === 'Delete') drop()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const asset = (i: number) => assets.get(angles[i]?.id)
  const name = (i: number) => {
    const a = asset(i)
    return a?.sourceColor ? a.name + ' · ' + a.sourceColor.name : a?.name
  }
  function syncLabel(angle: Angle) {
    const a = first.offset,
      b = a + end - first.start - 1
    return cameraFrame(angle, a) - a + ' → ' + (cameraFrame(angle, b) - b) + 'f'
  }
  const canAlign = (i: number) => !!(asset(0)?.hasSound && asset(i)?.hasSound)
  return (
    <Modal title="멀티캠 편집" close={close}>
      <div className="camera-room">
        <div className={stacked ? 'cam-view stacked' : 'cam-view'}>
          <div>
            <div className="cam-head cam-choice">
              <b>카메라</b>
              <span>1–{angles.length} 또는 클릭</span>
              <button
                className="cam-replace"
                aria-pressed={replace}
                onClick={() => setReplace(!replace)}
                title="카메라 선택 시 현재 컷 전체를 교체합니다 · Shift + 숫자"
              >
                현재 컷 교체
              </button>
            </div>
            <div className="cam-grid">
              <canvas
                ref={(el) => {
                  monitor.canvas = el
                }}
                width={960}
                height={540}
                aria-label="동시 카메라 화면"
              />
              <div>
                {(stacked ? [0, 1] : [0, 1, 2, 3]).map((i) => {
                  const a = angles[i]
                  const pos = a ? cameraFrame(a, first.offset + position - first.start) : 0
                  const absent = a && (pos < 0 || pos >= assets.get(a.id)!.frames)
                  return a ? (
                    <button
                      key={i}
                      aria-label={i + 1 + '번 카메라'}
                      aria-pressed={camera === i + 1}
                      disabled={absent}
                      onClick={(e) => choose(i, e.shiftKey)}
                    >
                      <b>{i + 1}</b>
                      {absent && <span>원본 범위 밖</span>}
                    </button>
                  ) : i === angles.length && available.length ? (
                    <button
                      key={i}
                      className="cam-add"
                      onClick={() => {
                        setPlaying(false)
                        setAngles([...angles, { id: available[0].id, delta: 0 }])
                      }}
                    >
                      <Plus size={16} />
                      카메라 추가
                    </button>
                  ) : (
                    <div key={i} className="cam-blank" />
                  )
                })}
              </div>
            </div>
          </div>
          <div>
            <div className="cam-head">
              <b>선택 화면 · {camera}번</b>
              <span>{name(camera - 1)}</span>
            </div>
            <canvas ref={screen} width={480} height={270} aria-label="선택 카메라 미리보기" />
          </div>
        </div>
        <div className="cam-transport">
          <Icon label="멀티캠 이전 프레임" icon={ChevronLeft} onClick={() => seek(position - 1)} />
          <Icon
            label={playing ? '멀티캠 정지' : '멀티캠 재생'}
            icon={playing ? Pause : Play}
            onClick={() => setPlaying(!playing)}
          />
          <Icon label="멀티캠 다음 프레임" icon={ChevronRight} onClick={() => seek(position + 1)} />
          <strong>{tc(position)}</strong>
          <input
            type="range"
            aria-label="멀티캠 위치"
            min={first.start}
            max={end - 1}
            value={position}
            style={fill((100 * (position - first.start)) / Math.max(1, end - 1 - first.start))}
            onChange={(e) => seek(+e.target.value)}
          />
          <span>{tc(end)}</span>
          <div className="cam-listen" role="group" aria-label="멀티캠 마이크 미리 듣기">
            <span title="원음만 비교합니다. 타임라인 오디오 설정은 유지됩니다.">
              <Headphones size={14} />
              미리 듣기
            </span>
            {options.map(({ asset, span, number }) => (
              <button
                type="button"
                key={asset.id}
                aria-label={number + '번 마이크 미리 듣기'}
                aria-pressed={number === solo}
                disabled={!span}
                title={asset.name + (span ? ' · Alt+' + number : ' · 녹음 없음')}
                onClick={() => setMic(number)}
              >
                {number}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={solo === -1}
              title="선택한 화면에 맞춰 마이크를 전환합니다. 적용 후 설정은 Shift+U에서 바꾸세요."
              onClick={() => setMic(-1)}
            >
              컷 따라
            </button>
            <button
              type="button"
              aria-label="마이크 미리 듣기 끄기"
              aria-pressed={solo === 0}
              title="미리 듣기 끄기 · Alt+0"
              onClick={() => setMic(0)}
            >
              <VolumeX size={14} />
            </button>
          </div>
          {cuts.length > 40 && (
            <small>
              막대 {from + 1}–{until}컷
            </small>
          )}
        </div>
        <div
          className="cam-strip"
          onPointerDown={grab}
          onPointerMove={(e) => move(e)}
          onPointerUp={(e) => move(e, true)}
          onPointerCancel={cancelDrag}
          onLostPointerCapture={() => {
            if (drag) cancelDrag()
          }}
        >
          {strip}
          {handles}
          <i style={{ left: atPercent(drag?.frame ?? position) }} />
        </div>
        <div className="cam-tools">
          <div className="cam-step">
            <Icon
              icon={SkipBack}
              label="이전 카메라 컷"
              disabled={!current}
              onClick={() => visit(-1)}
              size={14}
            />
            <span>
              <Scissors size={14} />
              {current + 1} / {cuts.length}컷
            </span>
            <Icon
              icon={SkipForward}
              label="다음 카메라 컷"
              disabled={current >= cuts.length - 1}
              onClick={() => visit(1)}
              size={14}
            />
          </div>
          <div className="cam-step">
            <span>
              {drag ? (
                <strong className="cam-drag-time">
                  {drag.frame > cuts[drag.index].frame ? '+' : ''}
                  {drag.frame - cuts[drag.index].frame}f
                </strong>
              ) : (
                '컷 시작'
              )}{' '}
              <b>{tc(drag?.frame ?? cuts[current].frame)}</b>
            </span>
            <button
              aria-label="전환점 한 프레임 앞당기기"
              disabled={!range || cuts[current].frame <= range.min}
              title="[ · Shift로 5프레임"
              onClick={() => roll(-1)}
            >
              −1f
            </button>
            <button
              aria-label="전환점 한 프레임 늦추기"
              disabled={!range || cuts[current].frame >= range.max}
              title="] · Shift로 5프레임"
              onClick={() => roll(1)}
            >
              +1f
            </button>
          </div>
          <button disabled={current <= 0} onClick={drop}>
            현재 전환 삭제
          </button>
          <Icon
            label="전환 취소"
            icon={Undo2}
            disabled={!undo.current.length}
            onClick={() => revert()}
            size={15}
          />
          <Icon
            label="전환 다시 실행"
            icon={Redo2}
            disabled={!redo.current.length}
            onClick={() => revert(true)}
            size={15}
          />
        </div>
        <div className="cam-settings">
          {angles.map((a, i) => (
            <div key={i}>
              <b>{i + 1}</b>
              {i === 0 ? (
                <>
                  <span>{name(i)}</span>
                  <small>
                    <AudioLines size={14} />
                    {first.followAudio
                      ? '적용 후 화면에 따라 전환'
                      : first.pinnedMic
                        ? pinned
                          ? pinned + '번 마이크 고정'
                          : '고정 마이크를 확인하세요.'
                        : asset(0)?.hasSound
                          ? '기준 소리 유지'
                          : '기준 영상 무음'}
                  </small>
                </>
              ) : (
                <>
                  <select
                    aria-label={i + 1 + '번 카메라 원본'}
                    value={a.id}
                    onChange={(e) => {
                      setPlaying(false)
                      setAngles(angles.map((x, j) => (i === j ? { id: e.target.value, delta: 0 } : x)))
                    }}
                  >
                    <option value={a.id}>{name(i)}</option>
                    {available.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                  {!a.drift && (
                    <NumberBox
                      label={i + 1 + '번 싱크'}
                      prefix="싱크"
                      value={a.delta}
                      min={first.start - end - first.offset + 1}
                      max={assets.get(a.id)!.frames - first.offset - 1}
                      unit="f"
                      change={(delta) => {
                        setPlaying(false)
                        setAngles(angles.map((x, j) => (j === i ? { ...x, delta: Math.round(delta) } : x)))
                      }}
                    />
                  )}
                  <button
                    type="button"
                    className="sync-drift"
                    aria-label={i + 1 + '번 두 지점 싱크'}
                    aria-pressed={adjust === i}
                    disabled={end - first.start < 2}
                    data-on={!!a.drift}
                    title="첫 장면과 마지막 장면의 싱크를 따로 맞춥니다"
                    onClick={() => {
                      setPlaying(false)
                      selectAdjust(adjust === i ? undefined : i)
                    }}
                  >
                    {a.drift ? syncLabel(a) : '두 지점'}
                  </button>
                  <button
                    className="sync-auto"
                    disabled={!canAlign(i)}
                    title={
                      canAlign(i)
                        ? '1번과 녹음을 비교합니다 · 현재 싱크에서 ±20초 탐색'
                        : '두 원본에 소리가 필요합니다. 싱크 값을 직접 입력하세요.'
                    }
                    aria-label={i + 1 + '번 자동 싱크'}
                    onClick={() => void measure(i)}
                  >
                    <AudioLines size={14} />
                    자동
                  </button>
                  {i >= 2 && i === angles.length - 1 && (
                    <Icon
                      icon={X}
                      label={i + 1 + '번 카메라 제외'}
                      disabled={cuts.some((cut) => cut.camera === i + 1)}
                      onClick={() => {
                        setPlaying(false)
                        undo.current = []
                        redo.current = []
                        if (adjust === i) selectAdjust(undefined)
                        setAngles(angles.slice(0, i))
                      }}
                    />
                  )}
                </>
              )}
            </div>
          ))}
        </div>
        {adjust !== undefined && angles[adjust] && (
          <SyncEnds
            i={adjust}
            measure={
              canAlign(adjust) && end - first.start >= 180 ? () => void measure(adjust, true) : undefined
            }
            angle={angles[adjust]}
            first={first}
            end={end}
            seek={seek}
            position={position}
            update={(next) => {
              setPlaying(false)
              setAngles(angles.with(adjust, next))
            }}
          />
        )}
        {sync && (
          <div role="status" className="sync-suggestion">
            <b>{sync.i + 1}번 싱크</b>
            {sync.result ? (
              <>
                <span>
                  {sync.result.calibration ? (
                    <>
                      {sync.result.calibration.start} → {sync.result.calibration.end}프레임 · 3구간 최저
                      상관도{' '}
                    </>
                  ) : (
                    <>
                      {sync.result.delta > 0 ? '+' : ''}
                      {sync.result.delta}프레임 · 음량 변화 상관도{' '}
                    </>
                  )}
                  {sync.result.score.toFixed(2)} · {(sync.result.overlap / 30).toFixed(1)}초 비교
                </span>
                {sync.result.calibration && (
                  <div className="sync-checks">
                    {sync.result.calibration.points.map((point, i) => {
                      const label = ['앞', '중간', '뒤'][i]
                      const where = first.start + point.frame - first.offset
                      return (
                        <button
                          type="button"
                          key={point.frame}
                          onClick={() => seek(where)}
                          title={tc(where) + ' · 상관도 ' + point.score.toFixed(2)}
                          aria-label={label + ' 구간 싱크 확인'}
                        >
                          {label} {point.delta > 0 ? '+' : ''}
                          {point.delta}f
                        </button>
                      )
                    })}
                  </div>
                )}
                <button
                  className="secondary"
                  onClick={() => {
                    setPlaying(false)
                    setAngles(
                      angles.map((x, i) =>
                        i === sync.i
                          ? (sync.result!.calibration?.angle ?? { id: x.id, delta: sync.result!.delta })
                          : x,
                      ),
                    )
                  }}
                >
                  {sync.result.calibration
                    ? '두 지점 반영'
                    : angles[sync.i]?.drift
                      ? '고정 싱크로 변경'
                      : '싱크 반영'}
                </button>
              </>
            ) : sync.error ? (
              <span>{sync.error}</span>
            ) : (
              <span>두 원본의 소리 비교 중 · {Math.round((sync.progress ?? 0) * 100)}%</span>
            )}
            <Icon
              icon={X}
              label="싱크 분석 닫기"
              onClick={() => {
                job.current?.abort()
                setSync(undefined)
              }}
            />
          </div>
        )}
        {(issue || error) && (
          <p role="alert" className="warning">
            {error || issue}
          </p>
        )}
        <div className="cam-footer">
          <span>
            Space 재생 · ↑ ↓ 컷 이동 · [ ] 전환점 조절 · Alt+숫자 마이크 비교 · 타임라인 소리 설정 유지
          </span>
          <button className="secondary" onClick={close}>
            취소
          </button>
          <button
            className="primary"
            disabled={!!issue || !!error || !!drag}
            onClick={() => apply(op, first.id, position)}
          >
            타임라인에 적용
          </button>
        </div>
      </div>
    </Modal>
  )
}

function SyncEnds({
  measure,
  i,
  angle,
  first,
  end,
  position,
  seek,
  update,
}: {
  measure?: () => void
  i: number
  angle: Angle
  first: Clip
  end: number
  position: number
  seek: (n: number) => void
  update: (x: Angle) => void
}) {
  const a = first.offset,
    b = a + end - first.start - 1
  const initial = cameraFrame(angle, a) - a
  const last = cameraFrame(angle, b) - b
  const f = a + position - first.start
  const offset = cameraFrame(angle, f) - f
  const sign = (n: number) => (n > 0 ? '+' : '') + n + 'f'
  const delta = last - initial
  return (
    <div className="sync-ends" role="group" aria-label={i + 1 + '번 싱크 보정'}>
      <div>
        <b>{i + 1}번 · 두 지점 싱크</b>
        <span>
          차이 {sign(delta)} · 현재 {sign(offset)}
        </span>
      </div>
      <button
        type="button"
        className="sync-auto"
        onClick={measure}
        disabled={!measure}
        title={
          measure
            ? '앞·중간·뒤 구간에서 소리를 비교합니다.'
            : '두 영상에 소리가 있고 6초 이상인 구간이 필요합니다.'
        }
        aria-label={i + 1 + '번 싱크 변화 분석'}
      >
        <AudioLines size={14} />
        변화 분석
      </button>
      {[false, true].map((tail) => {
        const where = tail ? end - 1 : first.start
        const name = tail ? '끝' : '시작'
        const other = tail ? initial : last
        return (
          <div key={name}>
            <button
              type="button"
              aria-label={i + 1 + '번 싱크 ' + name + ' 위치 보기'}
              onClick={() => seek(where)}
            >
              {name} <time>{tc(where)}</time>
            </button>
            <NumberBox
              label={i + 1 + '번 ' + name + ' 싱크'}
              unit="f"
              min={Math.max(-2592000, other - (b - a) + 1)}
              max={Math.min(2592000, other + (b - a) - 1)}
              value={tail ? last : initial}
              change={(v) => {
                const n = Math.round(v)
                update(calibrate(angle, a, b, tail ? initial : n, tail ? n : last))
              }}
            />
          </div>
        )
      })}
      <button
        type="button"
        className="secondary"
        disabled={!angle.drift}
        title="시작 싱크를 전체 구간에 고정합니다."
        onClick={() => update({ id: angle.id, delta: initial })}
      >
        차이 초기화
      </button>
    </div>
  )
}
