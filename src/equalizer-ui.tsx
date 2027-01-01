import { MixerPreview, type AudioMonitor } from './mixer-preview.ts'
import { useMemo, useLayoutEffect, useId, useRef, useState, type PointerEvent } from 'react'
import { Headphones, RotateCcw } from 'lucide-react'
import { eqPresets, eqNames, eqBands, responseDB, neutralEQ, type Equalizer } from './equalizer.ts'
import { NumberBox, fill, Icon } from './ui.tsx'
import { clamp } from './model.ts'
import './equalizer.css'
const presets = Object.keys(eqNames) as (keyof typeof eqNames)[]
const controls = [
  ['low', '저음', -12, 12, 0.5, 'dB'],
  ['mid', '중음', -12, 12, 0.5, 'dB'],
  ['frequency', '중심 주파수', 200, 6500, 10, 'Hz'],
  ['q', '폭 Q', 0.3, 4, 0.1, ''],
  ['high', '고음', -12, 12, 0.5, 'dB'],
] as const
const x = (hz: number) => 14 + Math.log10(hz / 20) * 90
const y = (db: number) => 52 - clamp(db, -16, 16) * 2.65
const matches = (a: Equalizer, b: Equalizer) =>
  (Object.keys(neutralEQ) as (keyof Equalizer)[]).every((k) => k === 'bypass' || a[k] === b[k])
export function EqualizerFields({
  eq,
  apply,
  monitor,
  clipId,
}: {
  monitor: AudioMonitor
  clipId: string
  eq?: Equalizer
  apply: (value?: Equalizer) => void
}) {
  const id = useId()
  const [draft, setDraft] = useState<Equalizer>()
  const pending = useRef<Equalizer | undefined>(undefined)
  const { project, engine, loop } = monitor
  const audition = useMemo(
    () => new MixerPreview(project, engine, loop, monitor.current),
    [project, engine, loop?.a, loop?.b],
  )
  const canceled = useRef(false)
  useLayoutEffect(() => {
    pending.current = undefined
    setDraft(undefined)
    function cancel() {
      if (!pending.current) return
      pending.current = undefined
      canceled.current = true
      setDraft(undefined)
      audition.finish(true)
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape' && pending.current) {
        event.preventDefault()
        event.stopPropagation()
        cancel()
      }
    }
    window.addEventListener('keydown', escape, true)
    window.addEventListener('blur', cancel)
    return () => {
      window.removeEventListener('keydown', escape, true)
      window.removeEventListener('blur', cancel)
      audition.finish(true)
    }
  }, [audition])
  const current = eq ?? neutralEQ
  const v = draft ?? current
  const preset = presets.find((name) => matches(v, eqPresets[name]))
  const curve = eqBands({ ...v, bypass: false })
  const db = (hz: number) => responseDB(curve, hz)
  const trace = Array.from({ length: 181 }, (_, i) => {
    const hz = 20 * 10 ** (i / 60)
    return (i ? 'L' : 'M') + x(hz).toFixed(1) + ' ' + y(db(hz)).toFixed(1)
  }).join(' ')
  function preview(next?: Equalizer) {
    if (next && canceled.current) return
    pending.current = next
    setDraft(next)
    if (next && !next.bypass) audition.move({ type: 'equalizer', id: clipId, eq: next })
    else if (!next) audition.finish(true)
  }
  function finish() {
    const next = pending.current
    if (!next) return
    pending.current = undefined
    setDraft(undefined)
    const changed = !matches(current, next)
    audition.finish(!changed)
    if (changed) apply(next)
  }
  function point(e: PointerEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    const px = ((e.clientX - box.left) * 300) / box.width,
      py = ((e.clientY - box.top) * 116) / box.height
    preview({
      ...v,
      frequency: clamp(Math.round(2 * 10 ** ((px - 14) / 90)) * 10, 200, 6500),
      mid: clamp(Math.round(((52 - py) * 2) / 2.65) / 2, -12, 12),
    })
  }
  return (
    <div
      className="eq-fields"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') canceled.current = false
      }}
      onPointerDownCapture={() => {
        canceled.current = false
      }}
    >
      <div className="eq-top">
        <select
          aria-label="이퀄라이저 프리셋"
          value={preset ?? (matches(v, neutralEQ) ? 'flat' : 'custom')}
          onChange={(e) =>
            apply(e.target.value === 'flat' ? undefined : eqPresets[e.target.value as keyof typeof eqPresets])
          }
        >
          <option value="flat">기본 설정</option>
          <option value="custom" disabled>
            사용자 설정
          </option>
          {presets.map((name) => (
            <option key={name} value={name}>
              {eqNames[name]}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="secondary"
          aria-pressed={v.bypass}
          onClick={() => apply({ ...v, bypass: !v.bypass })}
          title="이퀄라이저를 잠시 끄고 소리를 비교합니다"
        >
          <Headphones size={14} />
          원음 비교
        </button>
        <Icon
          icon={RotateCcw}
          label="이퀄라이저 초기화"
          onClick={() => apply(undefined)}
          size={14}
          disabled={!eq}
        />
      </div>
      <svg
        viewBox="0 0 300 116"
        role="img"
        aria-label={
          '이퀄라이저 주파수 응답 · ' +
          v.frequency +
          'Hz ' +
          (v.bypass ? '원음' : db(v.frequency).toFixed(1) + 'dB')
        }
        preserveAspectRatio="none"
        onPointerDown={(e) => {
          if (e.button === 0 && e.isPrimary && !e.currentTarget.closest('fieldset:disabled')) {
            e.currentTarget.setPointerCapture(e.pointerId)
            point(e)
          }
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId) && pending.current) point(e)
        }}
        onPointerUp={finish}
        onPointerCancel={() => preview()}
        onLostPointerCapture={() => preview()}
      >
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".3" />
            <stop offset="1" stopColor="currentColor" stopOpacity=".02" />
          </linearGradient>
        </defs>
        {[20, 100, 500, 2000, 10000, 20000].map((hz) => (
          <g key={hz}>
            <path stroke="#313a3f" d={'M' + x(hz) + ' 8V94'} />
            <text x={x(hz)} y={108} textAnchor="middle">
              {hz >= 1000 ? hz / 1000 + 'k' : hz}
            </text>
          </g>
        ))}
        {[-12, 0, 12].map((d) => (
          <g key={d}>
            <line
              x1="14"
              x2="284"
              y1={y(d)}
              y2={y(d)}
              stroke={d ? '#313a3f' : '#536069'}
              strokeDasharray={d ? '3 3' : undefined}
            />
            <text textAnchor="end" x="281" y={y(d) - 3}>
              {d > 0 ? '+12' : d}
            </text>
          </g>
        ))}
        <g opacity={v.bypass ? 0.39 : 1}>
          <path d={trace + ' V95 H14Z'} fill={'url(#' + id + ')'} />
          <path d={trace} fill="none" stroke="currentColor" strokeWidth="1.8" />
          <circle
            r="4"
            cx={x(v.frequency)}
            cy={y(v.mid)}
            fill="currentColor"
            stroke="#0c2822"
            strokeWidth="1.5"
          />
        </g>
        {v.bypass && <line x1="14" x2="284" y1="52" y2="52" stroke="#ffd599" strokeWidth="2" />}
      </svg>
      <div className="eq-cut">
        <label>
          <input
            type="checkbox"
            checked={!!v.lowCut}
            onChange={(e) => apply({ ...v, lowCut: e.target.checked ? 80 : 0 })}
          />
          저역 차단
        </label>
        {v.lowCut ? (
          <NumberBox
            label="저역 차단 주파수"
            min={40}
            max={250}
            unit="Hz"
            value={v.lowCut}
            change={(n) => apply({ ...v, lowCut: n })}
          />
        ) : (
          <span>꺼짐</span>
        )}
      </div>
      {controls.map(([field, label, min, max, step, unit]) => {
        const value = v[field]
        return (
          <div key={field} className="property">
            <span>{label}</span>
            <input
              aria-label={label}
              type="range"
              min={min}
              max={max}
              step={step}
              value={value}
              style={fill(((value - min) * 100) / (max - min))}
              onPointerDown={(e) => {
                if (e.button === 0) e.currentTarget.setPointerCapture(e.pointerId)
              }}
              onChange={(e) => preview({ ...v, [field]: +e.target.value })}
              onPointerUp={finish}
              onPointerCancel={() => preview()}
              onKeyUp={finish}
              onBlur={finish}
              onDoubleClick={() => apply({ ...v, [field]: neutralEQ[field] })}
            />
            <NumberBox
              label={label + ' 값'}
              value={value}
              step={step}
              min={min}
              max={max}
              unit={unit}
              change={(n) => apply({ ...v, [field]: n })}
            />
          </div>
        )
      })}
      <small>
        {v.bypass
          ? '원음을 듣고 있습니다. 원음 비교를 다시 누르면 설정한 소리로 돌아갑니다.'
          : '점을 끌어 중음을 조절하세요. Q를 높이면 더 좁은 대역이 바뀝니다.'}
      </small>
    </div>
  )
}
