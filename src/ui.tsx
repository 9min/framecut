import { type ReactNode, useMemo, useLayoutEffect, useRef, useState } from 'react'
import { X, type LucideIcon } from 'lucide-react'
import { clamp } from './model.ts'
export function Icon({
  icon: I,
  label,
  onClick,
  active,
  disabled,
  children,
  style,
  className = '',
  size = 17,
}: {
  icon: LucideIcon
  label: string
  onClick?: () => void
  active?: boolean
  disabled?: boolean
  children?: ReactNode
  style?: React.CSSProperties
  className?: string
  size?: number
}) {
  const glyph = useMemo(() => <I size={size} />, [I, size])
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      style={style}
      disabled={disabled}
      className={'icon ' + className + (active ? ' active' : '')}
      onClick={onClick}
    >
      {glyph}
      {children}
    </button>
  )
}
export function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
      aria-label={title}
    >
      <section>
        <header>
          <h2>{title}</h2>
          <Icon icon={X} label="닫기" onClick={close} />
        </header>
        {children}
      </section>
    </dialog>
  )
}
export function NumberBox({
  label,
  value,
  unit = '',
  min,
  max,
  change,
  step,
  prefix,
}: {
  label: string
  value: number
  unit?: string
  min: number
  max: number
  change: (n: number) => void
  step?: number
  prefix?: string
}) {
  const [text, setText] = useState(String(value))
  useLayoutEffect(() => setText(String(value)), [value])
  return (
    <label className="number">
      {prefix && <span>{prefix}</span>}
      <input
        aria-label={label}
        type="number"
        min={min}
        max={max}
        value={text}
        step={step}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          const n = text.trim() ? clamp(Number(text), min, max) : value
          setText(String(n))
          if (value !== n) change(n)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') {
            setText(String(value))
            e.currentTarget.value = String(value)
          }
        }}
      />
      {unit}
    </label>
  )
}
export const fill = (pct: number) => ({ '--fill': clamp(pct, 0, 100) + '%' }) as React.CSSProperties
