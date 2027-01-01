import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Pause, Play, Plus, Undo2, X, AudioLines, Scissors } from 'lucide-react'
import { alignSources } from './analyze.ts'
import type { Alignment } from './sync-audio.ts'
import { Modal, Icon, NumberBox, fill } from './ui.tsx'
import { clamp, tc, type Project, type Clip } from './model.ts'
import { Monitor } from './playback.ts'
import type { Bank } from './media.ts'
import {
  activeCamera,
  cameraGrid,
  cameraRun,
  cutCameras,
  switchAt,
  type CameraEdit,
  type Switch,
} from './multicam.ts'
import './multicam.css'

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
  const [cuts, setCuts] = useState(session.cuts)
  const job = useRef<AbortController | null>(null)
  const [sync, setSync] = useState<{ i: number; progress?: number; result?: Alignment; error?: string }>()
  useEffect(() => {
    setSync(undefined)
    return () => {
      job.current?.abort()
      job.current = null
    }
  }, [angles])
  const undo = useRef<Switch[][]>([])
  const [position, setPosition] = useState(head >= first.start && head < end ? head : first.start)
  const [playing, setPlaying] = useState(false)
  const [error, setError] = useState('')
  const screen = useRef<HTMLCanvasElement>(null)
  const monitor = useMemo(() => {
    const m = new Monitor()
    m.bank = bank
    return m
  }, [bank])
  const available = p.assets.filter((a) => a.kind === 'video' && !angles.some((angle) => angle.id === a.id))
  const stacked = angles.length === 2 && !available.length
  const grid = useMemo(() => cameraGrid(p, first, end, angles, stacked), [p, first, end, angles, stacked])
  const camera = activeCamera(cuts, position)
  const current = cuts.findLastIndex((cut) => cut.frame <= position)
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
    const i = (activeCamera(cuts, f) - 1) * (stacked ? 2 : 1)
    const canvas = screen.current
    if (!monitor.canvas || !canvas) return
    canvas
      .getContext('2d', { alpha: false })
      ?.drawImage(monitor.canvas, 480 * (i % 2), 270 * Math.floor(i / 2), 480, 270, 0, 0, 480, 270)
    canvas.dataset.camera = String(activeCamera(cuts, f))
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
  }, [cuts])
  useEffect(() => {
    setError('')
    if (playing) void monitor.play(grid, position >= end - 1 ? first.start : position, end)
    else monitor.seek(grid, position)
    return () => monitor.halt()
  }, [monitor, grid, playing, playing ? 0 : position])
  useEffect(
    () => () => {
      void monitor.audio?.close()
    },
    [monitor],
  )
  async function measure(i: number) {
    setPlaying(false)
    job.current?.abort()
    const controller = new AbortController()
    job.current = controller
    setSync({ i, progress: 0 })
    try {
      const result = await alignSources(
        p,
        bank.files,
        first.asset,
        angles[i].id,
        angles[i].delta,
        { a: first.offset, b: first.offset + end - first.start },
        first.offset + position - first.start,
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
  function seek(f: number) {
    setPlaying(false)
    setPosition(clamp(f, first.start, end - 1))
  }
  function write(next: Switch[]) {
    if (JSON.stringify(cuts) === JSON.stringify(next)) return
    if (undo.current.length === 100) undo.current.shift()
    undo.current.push(cuts)
    setCuts(next)
  }
  function choose(i: number) {
    const angle = angles[i]
    if (!angle) return
    const at = Number(monitor.canvas?.dataset.frame ?? position)
    const pos = first.offset + at - first.start + angle.delta
    if (pos < 0 || pos >= p.assets.find((a) => a.id === angle.id)!.frames) return
    write(switchAt(cuts, at, i + 1))
  }
  function drop() {
    if (current > 0) write(switchAt(cuts, cuts[current].frame, cuts[current - 1].camera))
  }
  function revert() {
    const prev = undo.current.pop()
    if (prev) setCuts(prev)
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement)?.tagName
      if (
        e.altKey ||
        tag === 'SELECT' ||
        (tag === 'INPUT' && (e.target as HTMLInputElement).type === 'number')
      )
        return
      if (e.metaKey || e.ctrlKey) {
        if (e.code !== 'KeyZ') return
        revert()
      } else if (/^[1-4]$/.test(e.key)) {
        if (!e.repeat) choose(+e.key - 1)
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
  const asset = (i: number) => p.assets.find((a) => a.id === angles[i]?.id)
  const name = (i: number) => asset(i)?.name
  const canAlign = (i: number) => !!(asset(0)?.hasSound && asset(i)?.hasSound)
  return (
    <Modal title="멀티캠 편집" close={close}>
      <div className="camera-room">
        <div className={stacked ? 'cam-view stacked' : 'cam-view'}>
          <div>
            <div className="cam-head">
              <b>카메라</b>
              <span>숫자 1–{angles.length} 또는 화면 클릭</span>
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
                  const pos = first.offset + position - first.start + (a?.delta ?? 0)
                  const absent = a && (pos < 0 || pos >= p.assets.find((x) => x.id === a.id)!.frames)
                  return a ? (
                    <button
                      key={i}
                      aria-label={i + 1 + '번 카메라'}
                      aria-pressed={camera === i + 1}
                      disabled={absent}
                      onClick={() => choose(i)}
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
        </div>
        <div className="cam-strip">
          {cuts.map(({ frame, camera }, i) => (
            <button
              key={frame}
              aria-label={tc(frame) + ' ' + camera + '번 컷으로 이동'}
              title={tc(frame) + ' · ' + name(camera - 1)}
              aria-current={i === current}
              style={{ width: (100 * ((cuts[i + 1]?.frame ?? end) - frame)) / (end - first.start) + '%' }}
              onClick={() => seek(frame)}
            >
              {camera}
            </button>
          ))}
          <i style={{ left: (100 * (position - first.start)) / (end - first.start) + '%' }} />
        </div>
        <div className="cam-tools">
          <span>
            <Scissors size={14} />
            {cuts.length}컷
          </span>
          <button disabled={current <= 0} onClick={drop}>
            현재 전환 삭제
          </button>
          <button disabled={!undo.current.length} onClick={revert}>
            <Undo2 size={14} />
            전환 취소
          </button>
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
                    {asset(0)?.hasSound ? '기준 소리 유지' : '기준 영상 무음'}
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
                  <NumberBox
                    label={i + 1 + '번 싱크'}
                    prefix="싱크"
                    value={a.delta}
                    min={first.start - end - first.offset + 1}
                    max={p.assets.find((x) => x.id === a.id)!.frames - first.offset - 1}
                    unit="f"
                    change={(delta) => {
                      setPlaying(false)
                      setAngles(angles.map((x, j) => (j === i ? { ...x, delta: Math.round(delta) } : x)))
                    }}
                  />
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
                        setAngles(angles.slice(0, i))
                      }}
                    />
                  )}
                </>
              )}
            </div>
          ))}
        </div>
        {sync && (
          <div role="status" className="sync-suggestion">
            <b>{sync.i + 1}번 싱크</b>
            {sync.result ? (
              <>
                <span>
                  {sync.result.delta > 0 ? '+' : ''}
                  {sync.result.delta}프레임 · 음량 변화 상관도 {sync.result.score.toFixed(2)} ·{' '}
                  {(sync.result.overlap / 30).toFixed(1)}초 비교
                </span>
                <button
                  className="secondary"
                  onClick={() => {
                    setPlaying(false)
                    setAngles(angles.map((x, i) => (i === sync.i ? { ...x, delta: sync.result!.delta } : x)))
                  }}
                >
                  싱크 반영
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
          <span>Space 재생 · ← → 한 프레임 · 싱크 +1은 다음 원본 프레임</span>
          <button className="secondary" onClick={close}>
            취소
          </button>
          <button
            className="primary"
            disabled={!!issue || !!error}
            onClick={() => apply(op, first.id, position)}
          >
            타임라인에 적용
          </button>
        </div>
      </div>
    </Modal>
  )
}
