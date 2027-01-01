import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { Check, ChevronLeft, ChevronRight, Eye, Pentagon, Redo2, Trash2, Undo2 } from 'lucide-react'
import { clamp, fitAspect, stop, tc, type Project, type Clip } from './model.ts'
import { isVideo, layout } from './tracks.ts'
import { Monitor } from './playback.ts'
import { Modal, Icon, NumberBox, fill } from './ui.tsx'
import type { Sources } from './media.ts'
import type { GradeEdit } from './grade.ts'
import { percent, polygonIssue, polygonSpace, translatePolygon, maxVertices, type Vertex } from './polygon.ts'
import './polygon.css'

type Props = {
  p: Project
  c: Clip
  head: number
  files: Sources
  close: () => void
  apply: (op: GradeEdit, f: number) => void
}
type Draft = { points: Vertex[]; closed: boolean; index: number }
type Drag = { pointer: number; from: Draft; next: Draft; start: Vertex; whole: boolean }
type Event = PointerEvent<SVGSVGElement>

export function PolygonPanel({ p, c, head, files, close, apply }: Props) {
  const [w, h] = fitAspect(p.ratio, 540)
  const [frame, seek] = useState(() => clamp(head, c.start, stop(c) - 1))
  const [draft, setDraft] = useState<Draft>(() => ({
    points: c.grade?.polygon ?? [],
    closed: !!c.grade?.polygon,
    index: 0,
  }))
  const [compare, toggle] = useState(false)
  const [inverse, invert] = useState(!!c.grade?.invertMask)
  const [feather, soften] = useState(c.grade?.feather ?? 0)
  const [error, report] = useState('')
  const [ready, show] = useState(false)
  const [monitor] = useState(() => new Monitor())
  const undo = useRef<Draft[]>([]),
    redo = useRef<Draft[]>([])
  const drag = useRef<Drag | undefined>(undefined)
  const { points, index, closed } = draft
  const selected = points[index]
  const issue = closed ? polygonIssue(points) : ''
  const valid = closed && !issue
  const disabled = p.locks[c.lane] || p.muted[c.lane] || c.disabled
  const asset = useMemo(() => p.assets.find((a) => a.id === (c.visual?.id || c.asset)), [c, p.assets])
  const space = useMemo(() => polygonSpace(c, frame, w, h, asset), [c, frame, w, h, asset])
  const dots = points.map(space.screen)
  const shape = dots.map(({ x, y }) => x + ',' + y).join(' ')
  const patch = { polygon: points, matte: null, feather: feather || null, invertMask: inverse || null }
  const source = useMemo(() => {
    const order: Clip['lane'][] = layout(p).order
    const lower = new Set(order.slice(order.indexOf(c.lane) + 1))
    const background = p.clips.filter((x) => lower.has(x.lane) && isVideo(x.lane))
    const clips = [
      ...background,
      { ...c, grade: undefined, exit: undefined, disabled: c.adjustment ? true : c.disabled },
    ]
    return { ...p, clips }
  }, [p, c])
  const preview = useMemo(
    () =>
      compare && valid
        ? {
            ...p,
            clips: p.clips.map((x) =>
              x.id === c.id
                ? {
                    ...x,
                    grade: { ...x.grade, matte: undefined, polygon: points, invertMask: inverse, feather },
                  }
                : x,
            ),
          }
        : source,
    [compare, valid, c, source, p, points, inverse, feather],
  )
  useLayoutEffect(() => {
    monitor.bank.files = files
    monitor.onReady = () => show(true)
    monitor.onError = report
    return () => {
      monitor.halt()
      monitor.bank.dispose()
    }
  }, [files, monitor])
  useLayoutEffect(() => {
    report('')
    show(false)
    monitor.seek(preview, frame)
  }, [monitor, preview, frame])
  function record(next: Draft, previous = draft) {
    if (undo.current.length === 100) undo.current.shift()
    undo.current.push(previous)
    redo.current = []
    setDraft(next)
    toggle(false)
  }
  function history(forward: boolean) {
    if (drag.current) return
    const from = forward ? redo : undo,
      to = forward ? undo : redo
    const next = from.current.pop()
    if (next) {
      to.current.push(draft)
      setDraft(next)
      toggle(false)
    }
  }
  function remove() {
    if (!selected || compare) return
    const next = points.filter((_, i) => i !== index)
    record({
      points: next,
      index: Math.max(0, Math.min(index, next.length - 1)),
      closed: closed && next.length >= 3,
    })
  }
  function finish() {
    if (!closed && points.length >= 3) record({ ...draft, closed: true, index: 0 })
  }
  function position(e: Event) {
    const r = e.currentTarget.getBoundingClientRect()
    return space.local(((e.clientX - r.left) * w) / r.width, ((e.clientY - r.top) * h) / r.height)
  }
  function begin(e: Event) {
    if (compare || !ready || drag.current || e.button !== 0 || !e.isPrimary) return
    e.preventDefault()
    e.currentTarget.focus()
    const el = e.target as SVGElement
    const hit = el.dataset.point
    const edge = el.dataset.edge
    const whole = el.dataset.inside !== undefined
    if (!closed && hit === '0' && points.length >= 3) {
      finish()
      return
    }
    const start = position(e)
    let next = draft
    if (hit !== undefined) next = { ...draft, index: Number(hit) }
    else if (!whole) {
      if (points.length >= maxVertices || (closed && edge === undefined)) return
      const at = edge !== undefined ? Number(edge) + 1 : points.length
      next = { ...draft, points: points.toSpliced(at, 0, start), index: at }
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { pointer: e.pointerId, from: draft, next, start, whole }
    setDraft(next)
  }
  function move(e: Event, up = false) {
    const hold = drag.current
    if (!hold || hold.pointer !== e.pointerId) return
    const point = position(e)
    const dx = point.x - hold.start.x,
      dy = point.y - hold.start.y
    const base = hold.next
    const original = base.points[base.index]
    const next = {
      ...base,
      points: hold.whole
        ? translatePolygon(base.points, dx, dy)
        : base.points.with(base.index, { x: percent(original.x + dx), y: percent(original.y + dy) }),
    }
    if (!up) {
      setDraft(next)
      return
    }
    drag.current = undefined
    if (JSON.stringify(next.points) !== JSON.stringify(hold.from.points)) record(next, hold.from)
    else setDraft(next)
  }
  function cancel() {
    if (!drag.current) return
    setDraft(drag.current.from)
    drag.current = undefined
  }
  function setPoint(point: Vertex) {
    if (selected) record({ ...draft, points: points.with(index, point) })
  }
  const choose = (d: number) => setDraft({ ...draft, index: (index + d + points.length) % points.length })
  return (
    <Modal title="다각형 마스크" close={close}>
      <div
        className="poly-edit"
        onKeyDown={(e) => {
          if (drag.current && e.key === 'Escape') {
            e.preventDefault()
            cancel()
            return
          }
          if ((e.target as Element).tagName === 'INPUT') return
          if ((e.metaKey || e.ctrlKey) && e.code === 'KeyZ') {
            e.preventDefault()
            history(e.shiftKey)
            return
          }
          if (compare || drag.current) return
          if (selected && (e.key === 'Backspace' || e.key === 'Delete')) {
            e.preventDefault()
            remove()
            return
          }
          if ((e.target as Element).tagName.toLowerCase() !== 'svg') return
          if (e.key === 'Enter') {
            e.preventDefault()
            finish()
            return
          }
          if (!selected || !e.key.startsWith('Arrow')) return
          e.preventDefault()
          const jump = e.shiftKey ? 1 : 0.1
          setPoint({
            x: percent(selected.x + (e.key === 'ArrowRight' ? jump : e.key === 'ArrowLeft' ? -jump : 0)),
            y: percent(selected.y + (e.key === 'ArrowDown' ? jump : e.key === 'ArrowUp' ? -jump : 0)),
          })
        }}
      >
        <div className="poly-head">
          <span>
            {c.lane}　{c.adjustment ? '조정 레이어' : asset?.name || '중첩 시퀀스'}
          </span>
          <Icon
            icon={Undo2}
            label="점 편집 취소"
            disabled={!undo.current.length}
            onClick={() => history(false)}
          />
          <Icon
            icon={Redo2}
            label="점 편집 다시 실행"
            disabled={!redo.current.length}
            onClick={() => history(true)}
          />
          <button
            className="secondary"
            aria-pressed={compare}
            disabled={!valid}
            onClick={() => toggle(!compare)}
          >
            <Eye size={14} />
            {compare ? '윤곽 편집' : '결과 보기'}
          </button>
        </div>{' '}
        <div
          className="poly-stage"
          data-display={ready ? (compare ? 'result' : 'edit') : 'loading'}
          style={{ width: 'min(100%, calc(min(51dvh, 510px) * ' + w / h + '))', aspectRatio: w + '/' + h }}
        >
          <canvas
            ref={(el) => {
              monitor.canvas = el
            }}
            width={w}
            height={h}
            aria-label="마스크 미리보기"
          />
          {!compare && (
            <svg
              viewBox={'0 0 ' + w + ' ' + h}
              role="application"
              aria-label="다각형 그리기"
              tabIndex={0}
              onPointerDown={begin}
              onPointerMove={(e) => move(e)}
              onPointerUp={(e) => move(e, true)}
              onPointerCancel={cancel}
              onLostPointerCapture={cancel}
            >
              <defs>
                <pattern
                  id="poly-line"
                  width="7"
                  height="7"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(35)"
                >
                  <rect width="2" height="7" fill="#96f2d6" opacity=".14" />
                </pattern>
              </defs>
              {closed && (
                <>
                  <path
                    d={(inverse ? '' : 'M0,0 H' + w + ' V' + h + ' H0 Z ') + 'M' + shape + 'Z'}
                    fillRule="evenodd"
                    fill="rgba(6,10,15,.53)"
                    pointerEvents="none"
                  />
                  <polygon data-inside="" points={shape} fill="url(#poly-line)" style={{ cursor: 'move' }} />
                </>
              )}
              <polyline
                points={shape + (closed ? ' ' + dots[0].x + ',' + dots[0].y : '')}
                fill="none"
                stroke={issue ? '#ff876f' : '#8dffdf'}
                strokeWidth={2}
                vectorEffect="non-scaling-stroke"
                pointerEvents="none"
              />
              {closed &&
                points.length < maxVertices &&
                dots.map((v, i) => {
                  const to = dots[(i + 1) % dots.length]
                  return (
                    <line
                      key={i}
                      data-edge={i}
                      x1={v.x}
                      y1={v.y}
                      x2={to.x}
                      y2={to.y}
                      stroke="transparent"
                      strokeWidth={14}
                      vectorEffect="non-scaling-stroke"
                      style={{ cursor: 'copy' }}
                    />
                  )
                })}
              {dots.map((v, i) => (
                <g key={i} transform={'translate(' + v.x + ' ' + v.y + ')'}>
                  <circle
                    r={12}
                    stroke="transparent"
                    strokeWidth={14}
                    vectorEffect="non-scaling-stroke"
                    data-point={i}
                    fill="transparent"
                    style={{ cursor: 'grab' }}
                  />
                  <circle
                    r={i === index ? 7 : 6}
                    pointerEvents="none"
                    stroke="#0f2723"
                    strokeWidth={2}
                    vectorEffect="non-scaling-stroke"
                    fill={i === index ? '#fff' : i === 0 && !closed ? '#ffc86d' : '#6ff3d0'}
                  />
                  {i === index && (
                    <circle
                      r={10}
                      fill="none"
                      stroke="#fff"
                      strokeWidth={1.5}
                      vectorEffect="non-scaling-stroke"
                      pointerEvents="none"
                    />
                  )}
                </g>
              ))}
            </svg>
          )}
          {!ready && !error && <small>화면 준비 중</small>}
        </div>
        <div className="poly-scrub">
          <Icon
            icon={ChevronLeft}
            label="마스크 이전 프레임"
            disabled={frame <= c.start}
            onClick={() => seek(frame - 1)}
          />
          <time>{tc(frame)}</time>
          <input
            aria-label="다각형 확인 위치"
            type="range"
            min={c.start}
            max={stop(c) - 1}
            value={frame}
            style={fill((100 * (frame - c.start)) / Math.max(c.len - 1, 1))}
            onChange={(e) => seek(Number(e.target.value))}
          />
          <Icon
            icon={ChevronRight}
            label="마스크 다음 프레임"
            disabled={frame >= stop(c) - 1}
            onClick={() => seek(frame + 1)}
          />
        </div>
        <div className="poly-options">
          <div>
            <Pentagon size={15} />
            <b>{closed ? '닫힌 영역' : points.length + ' / ' + maxVertices + '점'}</b>
            {!closed && (
              <button className="secondary" disabled={points.length < 3} onClick={finish}>
                영역 닫기
              </button>
            )}
            {closed && (
              <>
                <Icon icon={ChevronLeft} label="이전 꼭짓점" onClick={() => choose(-1)} />
                <span>
                  {index + 1} / {points.length}
                </span>
                <Icon icon={ChevronRight} label="다음 꼭짓점" onClick={() => choose(1)} />
              </>
            )}
          </div>
          {selected && !compare && (
            <div className="poly-coords">
              {(['x', 'y'] as const).map((k) => (
                <NumberBox
                  key={k}
                  label={'꼭짓점 ' + k.toUpperCase()}
                  prefix={k.toUpperCase()}
                  unit="%"
                  value={selected[k]}
                  min={0}
                  max={100}
                  step={0.1}
                  change={(v) => setPoint({ ...selected, [k]: percent(v) })}
                />
              ))}
              <Icon icon={Trash2} label="꼭짓점 삭제" onClick={remove} />
            </div>
          )}
          <div>
            <label>
              <input type="checkbox" checked={inverse} onChange={(e) => invert(e.target.checked)} /> 반전
            </label>
            <NumberBox
              label="다각형 페더"
              prefix="페더"
              unit="px"
              value={feather}
              min={0}
              max={108}
              change={(v) => soften(Math.round(v))}
            />
          </div>
        </div>
        {disabled || issue || error ? (
          <p role="alert" className="warning">
            {disabled ? '트랙 표시와 잠금 상태를 확인하세요.' : error || issue}
          </p>
        ) : (
          <p className="poly-tip">
            {compare
              ? '실제 합성 결과입니다. 위치를 옮겨 다른 프레임도 확인하세요.'
              : closed
                ? '선 위를 눌러 점을 추가합니다. 점이나 안쪽을 끌어 옮기고, 선택한 점은 방향키로 미세 조정할 수 있습니다.'
                : '경계를 따라 점을 찍고 첫 점을 다시 누르거나 Enter로 닫으세요. 자르기 영역 안에서 편집됩니다.'}
          </p>
        )}
        <footer>
          <button
            className="secondary"
            disabled={!points.length}
            onClick={() => record({ points: [], index: 0, closed: false })}
          >
            다시 그리기
          </button>
          <button className="secondary" onClick={close}>
            취소
          </button>
          <button
            className="primary"
            disabled={disabled || !valid || !!error || !ready}
            onClick={() => apply({ type: 'grade', id: c.id, patch }, frame)}
          >
            <Check size={15} />
            마스크 적용
          </button>
        </footer>
      </div>
    </Modal>
  )
}
