import { useState, useMemo, useLayoutEffect, useRef } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Play,
  Pause,
  Check,
  RotateCcw,
  ArrowDownToLine,
  SquareSplitHorizontal,
  Layers,
} from 'lucide-react'
import { clamp, edit, tc, fitAspect, stop, duration, type Project } from './model.ts'
import { childProject, type Sequence, type PlaceSequence } from './sequences.ts'
import { followers, layout, isVideo } from './tracks.ts'
import { Monitor } from './playback.ts'
import type { Sources } from './media.ts'
import { Modal, Icon, NumberBox } from './ui.tsx'
import './sequence-source.css'

type Props = {
  p: Project
  head: number
  files: Sources
  id: string
  close: () => void
  apply: (op: PlaceSequence) => void
}
const modes = [
  ['add', '빈 구간', Layers],
  ['insert', '삽입', SquareSplitHorizontal],
  ['overwrite', '덮어쓰기', ArrowDownToLine],
] as const

export function SequenceSource(props: Props) {
  const s = props.p.sequences?.find((x) => x.id === props.id)
  return (
    <Modal title="시퀀스 원본 모니터" close={props.close}>
      {s ? <Viewer {...props} sequence={s} /> : <p role="alert">시퀀스를 찾지 못했습니다.</p>}
    </Modal>
  )
}
function Viewer({ p, head, files, sequence: s, apply, close }: Props & { sequence: Sequence }) {
  const child = useMemo(() => childProject(p, s), [p, s])
  const content = useMemo(() => duration(child), [child])
  const lanes = layout(p).order.filter(isVideo)
  const [lane, choose] = useState<PlaceSequence['lane']>(
    () => lanes.find((l) => l === 'V1' && !p.locks[l]) ?? lanes.find((l) => !p.locks[l]) ?? 'V1',
  )
  const [toEnd, append] = useState(false)
  const [mode, select] = useState<'add' | 'insert' | 'overwrite'>('add')
  const [position, show] = useState(0)
  const [playing, run] = useState(false)
  const [{ a, b }, mark] = useState({ a: 0, b: s.frames })
  const [w, h] = fitAspect(p.ratio, 540)
  const [monitor] = useState(() => new Monitor())
  const screen = useRef<HTMLCanvasElement>(null)
  const [error, report] = useState('')
  const frame = toEnd ? duration(p) : head
  const plan = useMemo(() => {
    const op: PlaceSequence = { type: 'placeSequence', sequence: s.id, lane, frame, range: { a, b }, mode }
    const targets = mode === 'insert' ? followers(p, 'insert', lane) : [lane]
    const n = p.clips.filter(
      (x) => targets.includes(x.lane) && stop(x) > frame && (mode === 'insert' || x.start < frame + b - a),
    ).length
    let reason = ''
    try {
      edit(p, op)
    } catch (e) {
      reason = (e as Error).message
    }
    return { op, n, reason, targets }
  }, [p, lane, frame, mode, a, b, s.id])
  useLayoutEffect(() => {
    monitor.canvas = screen.current
    monitor.bank.files = files
    monitor.onError = (e) => {
      run(false)
      report(e)
    }
    monitor.onReady = (f) => {
      if (monitor.running) show(f)
    }
    return () => {
      monitor.halt()
      monitor.bank.dispose()
      void monitor.audio?.close()
    }
  }, [monitor, files])
  useLayoutEffect(() => {
    monitor.onEnd = () => {
      run(false)
      show(b - 1)
    }
    if (playing) void monitor.play(child, position, b)
    else monitor.seek(child, position)
    return () => monitor.halt()
  }, [child, monitor, playing, playing ? 0 : position, b])
  function seek(f: number) {
    run(false)
    report('')
    show(clamp(Math.round(f), 0, s.frames - 1))
  }
  function toggle() {
    if (playing) return run(false)
    if (position < a || position >= b - 1) show(a)
    report('')
    run(true)
  }
  function edge(start: boolean) {
    run(false)
    mark(
      start ? { a: position, b: Math.max(b, position + 1) } : { a: Math.min(a, position), b: position + 1 },
    )
  }
  useLayoutEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        (e.target as HTMLElement).matches('select,input:not([type=range])')
      )
        return
      const jump = e.shiftKey ? 5 : 1
      const shortcuts: Record<string, () => void> = {
        KeyI: () => edge(true),
        KeyO: () => edge(false),
        Space: toggle,
        ArrowLeft: () => seek(position - jump),
        ArrowRight: () => seek(position + jump),
        Home: () => seek(a),
        End: () => seek(b - 1),
      }
      if (!Object.hasOwn(shortcuts, e.code)) return
      e.preventDefault()
      if (e.code !== 'Space' || !e.repeat) shortcuts[e.code]()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  return (
    <div className="seq-source">
      <section>
        <div className="seq-source-info">
          <strong title={s.name}>{s.name}</strong>
          <small>{s.clips.length}컷</small>
          <time>{tc(s.frames)}</time>
        </div>
        <div className="seq-source-picture">
          <canvas ref={screen} width={w} height={h} aria-label="시퀀스 원본 화면" />
          {error && <p role="alert">{error}</p>}
        </div>
        <div className="seq-source-time">
          <time>{tc(position)}</time>
          <Icon
            label="시퀀스 이전 프레임"
            icon={ChevronLeft}
            disabled={position === 0}
            onClick={() => seek(position - 1)}
          />
          <Icon
            label={playing ? '시퀀스 정지' : '시퀀스 구간 재생'}
            icon={playing ? Pause : Play}
            onClick={toggle}
          />
          <Icon
            label="시퀀스 다음 프레임"
            icon={ChevronRight}
            disabled={position === s.frames - 1}
            onClick={() => seek(position + 1)}
          />
          <small>
            {position + 1} / {s.frames}
          </small>
        </div>
        <div className="seq-source-slider">
          <i style={{ left: (a / s.frames) * 100 + '%', width: ((b - a) / s.frames) * 100 + '%' }} />
          <input
            aria-label="시퀀스 탐색"
            type="range"
            min={0}
            max={s.frames - 1}
            value={position}
            onChange={(e) => seek(+e.target.value)}
          />
        </div>
        <div className="seq-source-edges">
          <button className="secondary" onClick={() => edge(true)}>
            <kbd>I</kbd> 시작
          </button>
          <button title="선택 시작으로 이동" onClick={() => seek(a)}>
            {tc(a)}
          </button>
          <span />
          <button className="secondary" onClick={() => edge(false)}>
            <kbd>O</kbd> 끝
          </button>
          <button title="선택 끝으로 이동" onClick={() => seek(b - 1)}>
            {tc(b - 1)}
          </button>
          <Icon
            label="시퀀스 전체 구간 복원"
            icon={RotateCcw}
            onClick={() => {
              seek(0)
              mark({ a: 0, b: s.frames })
            }}
          />
        </div>
      </section>
      <aside>
        <div className="seq-source-info">
          <b>가져올 구간</b>
          <time>{tc(b - a)}</time>
        </div>
        <div className="seq-boundaries">
          <NumberBox
            prefix="시작"
            label="시퀀스 시작 프레임"
            value={a + 1}
            min={1}
            max={b}
            step={1}
            change={(n) => {
              const f = Math.round(n) - 1
              seek(f)
              mark({ a: f, b })
            }}
          />
          <NumberBox
            prefix="끝"
            label="시퀀스 끝 프레임"
            value={b}
            min={a + 1}
            max={s.frames}
            step={1}
            change={(n) => {
              const f = Math.round(n)
              seek(f - 1)
              mark({ a, b: f })
            }}
          />
        </div>
        <small>첫 장은 1번입니다. 끝 장을 포함해 {b - a}프레임을 사용합니다.</small>
        {content > 0 && content < s.frames && (
          <button
            className="secondary"
            onClick={() => {
              seek(0)
              mark({ a: 0, b: content })
            }}
          >
            마지막 클립까지 선택 · {tc(content)}
          </button>
        )}
        <div className="seq-source-info">
          <b>배치 위치</b>
          <time>{tc(frame)}</time>
        </div>
        <div className="seq-location">
          <select
            aria-label="시퀀스 배치 위치"
            value={toEnd ? 'end' : 'cursor'}
            onChange={(e) => append(e.target.value === 'end')}
          >
            <option value="cursor">재생 헤드</option>
            <option value="end">타임라인 끝</option>
          </select>
          <select
            aria-label="시퀀스 배치 트랙"
            value={lane}
            onChange={(e) => choose(e.target.value as PlaceSequence['lane'])}
          >
            {lanes.map((l) => (
              <option key={l} value={l} disabled={p.locks[l]}>
                {l}
                {p.locks[l] ? ' 잠김' : ''}
              </option>
            ))}
          </select>
        </div>
        <div className="seq-modes" role="group" aria-label="시퀀스 배치 방법">
          {modes.map(([m, label, Icon]) => (
            <button key={m} aria-pressed={mode === m} onClick={() => select(m)}>
              <Icon size={16} />
              {label}
            </button>
          ))}
        </div>
        <div className="seq-source-change" role={plan.reason ? 'alert' : 'status'}>
          {plan.reason ||
            (mode === 'insert'
              ? plan.targets.join(' · ') + '의 ' + plan.n + '개 클립을 나누거나 뒤로 밉니다.'
              : mode === 'overwrite'
                ? lane + '의 ' + plan.n + '개 클립과 겹치는 구간을 바꿉니다.'
                : '기존 클립 위치를 유지합니다.')}
        </div>
        <footer>
          <button className="secondary" onClick={close}>
            취소
          </button>
          <button
            className="primary"
            disabled={!!plan.reason}
            onClick={() => {
              monitor.halt()
              run(false)
              apply(plan.op)
            }}
          >
            <Check size={15} />
            {mode === 'insert' ? '구간 삽입' : mode === 'overwrite' ? '구간 덮어쓰기' : '구간 배치'}
          </button>
        </footer>
      </aside>
    </div>
  )
}
