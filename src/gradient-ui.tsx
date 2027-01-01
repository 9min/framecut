import { useId, useRef, useState, type PointerEvent } from 'react'
import { RotateCcw } from 'lucide-react'
import { clamp } from './model.ts'
import { NumberBox, Icon } from './ui.tsx'
import { sky, vignette, validGradient, type Gradient } from './gradient.ts'
import './gradient.css'

const pct = (n: number) => n + '%'
type End = 'start' | 'end'
export function GradientControl({
  value,
  apply,
  locked,
}: {
  value?: Gradient
  apply: (g: Gradient | null) => void
  locked: boolean
}) {
  const id = useId()
  const [draft, setDraft] = useState<Gradient>()
  const drag = useRef<{ side: End; pointer: number; value: Gradient } | undefined>(undefined)
  const g = draft ?? value
  const [attempt, retry] = useState(0)
  const [error, report] = useState('')
  function commit(next: Gradient | null) {
    report('')
    if (next && !validGradient(next)) {
      retry((n) => n + 1)
      report('두 점을 1% 이상 떨어뜨리세요.')
      return
    }
    apply(next)
  }
  function cancel() {
    drag.current = undefined
    setDraft(undefined)
  }
  function place(e: PointerEvent<SVGSVGElement>, begin = false) {
    if (locked || !value || !e.isPrimary) return
    const box = e.currentTarget.getBoundingClientRect()
    const x = clamp(Math.round(((e.clientX - box.left) * 100) / box.width), 0, 100)
    const y = clamp(Math.round(((e.clientY - box.top) * 100) / box.height), 0, 100)
    if (begin) {
      if (e.button !== 0) return
      const dist = (a: number, b: number) => Math.hypot((a - x) * box.width, (b - y) * box.height)
      const side = dist(value.x1, value.y1) < dist(value.x2, value.y2) ? 'start' : 'end'
      e.currentTarget.focus({ preventScroll: true })
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.current = { side, pointer: e.pointerId, value }
    }
    const d = drag.current
    if (!d || d.pointer !== e.pointerId || value !== d.value) return
    const next = d.side === 'start' ? { ...value, x1: x, y1: y } : { ...value, x2: x, y2: y }
    if (validGradient(next)) setDraft(next)
  }
  const first = g?.reverse ? '#152126' : '#a4ffe7'
  const last = g?.reverse ? '#a4ffe7' : '#152126'
  const stops = g && (
    <>
      <stop offset={pct(g.hold)} stopColor={first} />
      <stop offset="100%" stopColor={last} />
    </>
  )
  return (
    <div className="gradient-control">
      <div className="property">
        <span>그라데이션</span>
        <select
          aria-label="그라데이션 마스크"
          value={g?.kind ?? 'off'}
          onChange={(e) =>
            commit(e.target.value === 'linear' ? sky : e.target.value === 'radial' ? vignette : null)
          }
        >
          <option value="off">없음</option>
          <option value="linear">선형</option>
          <option value="radial">방사형</option>
        </select>
        {g && (
          <Icon
            icon={RotateCcw}
            label="그라데이션 초기화"
            onClick={() => commit(g.kind === 'linear' ? sky : vignette)}
          />
        )}
      </div>
      {g && (
        <>
          <svg
            role="img"
            tabIndex={locked ? -1 : 0}
            aria-label="그라데이션 범위 · 두 점을 끌어 조절"
            viewBox="0 0 240 128"
            preserveAspectRatio="none"
            onPointerDown={(e) => place(e, true)}
            onPointerMove={(e) => place(e)}
            onPointerCancel={cancel}
            onLostPointerCapture={cancel}
            onKeyDown={(e) => {
              if (e.key === 'Escape') cancel()
            }}
            onPointerUp={(e) => {
              if (drag.current?.pointer === e.pointerId && value === drag.current.value && draft)
                commit(draft)
              cancel()
            }}
          >
            <defs>
              {g.kind === 'linear' ? (
                <linearGradient id={id} x1={pct(g.x1)} x2={pct(g.x2)} y1={pct(g.y1)} y2={pct(g.y2)}>
                  {stops}
                </linearGradient>
              ) : (
                <radialGradient
                  id={id}
                  cx={pct(g.x1)}
                  cy={pct(g.y1)}
                  r={pct(Math.hypot(g.x2 - g.x1, g.y2 - g.y1))}
                >
                  {stops}
                </radialGradient>
              )}
            </defs>
            <rect rx="5" width="240" height="128" fill={'url(#' + id + ')'} />
            <path d="M80 0V128M160 0V128M0 42.67H240M0 85.33H240" stroke="#ffffff42" strokeWidth=".8" />
            <line
              x1={pct(g.x1)}
              y1={pct(g.y1)}
              x2={pct(g.x2)}
              y2={pct(g.y2)}
              stroke="#0d1518"
              strokeWidth="2.5"
            />
            <line
              x1={pct(g.x1)}
              y1={pct(g.y1)}
              x2={pct(g.x2)}
              y2={pct(g.y2)}
              stroke="#fff"
              strokeWidth="1.3"
              strokeDasharray="3 3"
            />
            {[
              [g.x1, g.y1],
              [g.x2, g.y2],
            ].map(([x, y], i) => (
              <g key={i} transform={'translate(' + x * 2.4 + ' ' + y * 1.28 + ')'}>
                <circle r="8" stroke="#fff" strokeWidth="1.4" fill="#122530" />
                <text textAnchor="middle" y="3.4" fontSize="10" fill="#fff">
                  {i + 1}
                </text>
              </g>
            ))}
          </svg>
          <small>두 점을 끌어 조절하세요. 밝은 곳에 효과가 남습니다.</small>
          {(
            [
              ['시작', 'x1', 'y1'],
              ['끝', 'x2', 'y2'],
            ] as const
          ).map(([name, x, y], i) => (
            <div className="gradient-point" key={x}>
              <span>
                {i + 1} · {name}
              </span>
              {([x, y] as const).map((field) => (
                <NumberBox
                  key={field + attempt}
                  prefix={field[0].toUpperCase()}
                  label={'그라데이션 ' + name + ' ' + field[0].toUpperCase()}
                  value={g[field]}
                  min={0}
                  max={100}
                  unit="%"
                  change={(n) => commit({ ...g, [field]: n })}
                />
              ))}
            </div>
          ))}
          <div className="gradient-point">
            <label>
              <input
                type="checkbox"
                checked={g.reverse}
                onChange={(e) => commit({ ...g, reverse: e.target.checked })}
              />
              그라데이션 반전
            </label>
            <NumberBox
              prefix="유지"
              label="그라데이션 유지 구간"
              value={g.hold}
              min={0}
              max={95}
              unit="%"
              change={(hold) => commit({ ...g, hold })}
            />
          </div>
          {error && <small role="alert">{error}</small>}
        </>
      )}
    </div>
  )
}
