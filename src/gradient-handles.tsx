import { useLayoutEffect, useRef, useState, type PointerEvent, type KeyboardEvent } from 'react'
import { clock, gradientKey, sampleGradient, validGeometry } from './gradient-keys.ts'
import { percent, polygonSpace, translatePolygon, type Vertex } from './polygon.ts'
import type { Asset, Clip } from './model.ts'
import type { Gradient } from './gradient.ts'
import './gradient-handles.css'

type Part = 'start' | 'end' | 'both'
type Props = {
  source: Clip
  asset?: Asset
  w: number
  h: number
  head: number
  update: (gradient: Gradient, preview: boolean) => void
  cancel: () => void
}
type Drag = { pointer: number; part: Part; origin: Vertex; pending?: Gradient }
function offset(g: Gradient, part: Part, x: number, y: number) {
  const a = { x: g.x1, y: g.y1 },
    b = { x: g.x2, y: g.y2 }
  const [start, end] =
    part === 'both'
      ? translatePolygon([a, b], x, y)
      : [a, b].map((p, i) =>
          i === (part === 'start' ? 0 : 1) ? { x: percent(p.x + x), y: percent(p.y + y) } : p,
        )
  return { ...g, x1: start.x, y1: start.y, x2: end.x, y2: end.y }
}

export function GradientHandles({ source: c, asset, w, h, head, update, cancel }: Props) {
  const base = sampleGradient(c.grade!.gradient!, clock(c, head))
  const [error, report] = useState('')
  const [draft, preview] = useState<Gradient>()
  const g = draft ?? base
  // The ramp uses full picture coordinates. The crop affects the separate shape mask only.
  const space = polygonSpace(
    { ...c, grade: undefined },
    head,
    w,
    h,
    c.adjustment || c.sequence ? undefined : asset,
  )
  const a = space.screen({ x: g.x1, y: g.y1 }),
    b = space.screen({ x: g.x2, y: g.y2 })
  const origin = space.screen({ x: 0, y: 0 }),
    u = space.screen({ x: 1, y: 0 }),
    v = space.screen({ x: 0, y: 1 })
  const matrix = [u.x - origin.x, u.y - origin.y, v.x - origin.x, v.y - origin.y, origin.x, origin.y]
  const dx = g.x2 - g.x1,
    dy = g.y2 - g.y1,
    r = Math.hypot(dx, dy)
  const drag = useRef<Drag | undefined>(undefined)
  useLayoutEffect(() => {
    const reset = () => {
      if (!drag.current) return
      drag.current = undefined
      preview(undefined)
      cancel()
    }
    window.addEventListener('blur', reset)
    return () => {
      window.removeEventListener('blur', reset)
      reset()
    }
  }, [c, w, h])
  function stop() {
    if (!drag.current) return
    drag.current = undefined
    preview(undefined)
    cancel()
  }
  function change(part: Part, x: number, y: number, transient: boolean) {
    const value = offset(base, part, x, y)
    if (!validGeometry(value)) {
      if (drag.current?.pending) {
        drag.current.pending = undefined
        preview(undefined)
        cancel()
      }
      report('두 점을 1% 이상 떨어뜨리세요.')
      return
    }
    report('')
    if (value.x1 === base.x1 && value.y1 === base.y1 && value.x2 === base.x2 && value.y2 === base.y2) {
      if (drag.current?.pending) {
        drag.current.pending = undefined
        preview(undefined)
        cancel()
      }
      return
    }
    try {
      const result = base.keys ? gradientKey(c, head, 'set', value) : value
      if (transient && drag.current) {
        drag.current.pending = result
        preview(value)
      }
      update(result, transient)
    } catch (e) {
      report(e instanceof Error ? e.message : '키프레임을 확인하세요.')
    }
  }
  const root = useRef<HTMLDivElement>(null)
  const point = (e: PointerEvent) => {
    const rect = root.current!.getBoundingClientRect()
    return space.local(e.clientX - rect.left, e.clientY - rect.top)
  }
  function begin(e: PointerEvent, part: Part) {
    if (e.button !== 0 || !e.isPrimary || drag.current) return
    e.preventDefault()
    e.stopPropagation()
    const el = e.currentTarget as HTMLButtonElement | SVGLineElement
    el.focus({ preventScroll: true })
    el.setPointerCapture(e.pointerId)
    drag.current = { pointer: e.pointerId, origin: point(e), part }
    report('')
  }
  function move(e: PointerEvent) {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    const p = point(e)
    change(d.part, p.x - d.origin.x, p.y - d.origin.y, true)
  }
  function end(e: PointerEvent) {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    drag.current = undefined
    preview(undefined)
    if (d.pending) update(d.pending, false)
  }
  function key(e: KeyboardEvent, part: Part) {
    if (drag.current) {
      if (e.key === 'Escape') stop()
      e.stopPropagation()
      e.preventDefault()
      return
    }
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return
    e.stopPropagation()
    e.preventDefault()
    const n = e.shiftKey ? 5 : e.altKey ? 0.1 : 1
    change(
      part,
      e.key === 'ArrowRight' ? n : e.key === 'ArrowLeft' ? -n : 0,
      e.key === 'ArrowDown' ? n : e.key === 'ArrowUp' ? -n : 0,
      false,
    )
  }
  const controls = (part: Part) => ({
    onPointerDown: (e: PointerEvent) => begin(e, part),
    onPointerMove: move,
    onPointerUp: end,
    onPointerCancel: stop,
    onLostPointerCapture: stop,
    onKeyDown: (e: KeyboardEvent) => key(e, part),
  })
  function boundary(t: number) {
    if (g.kind === 'radial') return <circle cx={g.x1} cy={g.y1} r={r * t} />
    const x = g.x1 + t * dx,
      y = g.y1 + t * dy,
      s = 150 / r
    return <line x1={x - dy * s} y1={y + dx * s} x2={x + dy * s} y2={y - dx * s} />
  }
  const ends = { x1: a.x, y1: a.y, x2: b.x, y2: b.y }
  return (
    <div className="gradient-handles" ref={root} onDoubleClick={(e) => e.stopPropagation()}>
      <svg width={w} height={h}>
        <g transform={'matrix(' + matrix.join(' ') + ')'}>
          <svg width="100" height="100" overflow="hidden" className="gradient-guides" aria-hidden="true">
            {(g.hold > 0 || g.kind === 'linear') && boundary(g.hold / 100)}
            {boundary(1)}
          </svg>
        </g>
        <line {...ends} stroke="#0a1422" strokeWidth="3" />
        <line {...ends} stroke="#89ffe4" strokeWidth="1.4" />
        <line
          className="gradient-line"
          {...ends}
          aria-label="그라데이션 두 점 함께 이동"
          tabIndex={0}
          role="group"
          {...controls('both')}
        />
      </svg>
      {[a, b].map((p, i) => (
        <button
          type="button"
          key={i}
          className={g.reverse === !!i ? 'bright' : ''}
          style={{ left: p.x, top: p.y }}
          aria-label={'그라데이션 ' + (i ? '끝점' : '시작점') + ' 이동'}
          title="두 점을 잇는 선을 끌면 함께 이동합니다. 방향키로 미세 조정합니다."
          {...controls(i ? 'end' : 'start')}
        >
          {i + 1}
        </button>
      ))}
      {error ? (
        <b className="drag-readout" role="alert">
          {error}
        </b>
      ) : (
        draft && (
          <b className="drag-readout">
            {draft.x1.toFixed(1)}, {draft.y1.toFixed(1)}　→　{draft.x2.toFixed(1)}, {draft.y2.toFixed(1)} %
          </b>
        )
      )}
    </div>
  )
}
