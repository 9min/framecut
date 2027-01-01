import { useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import {
  Pipette,
  ArrowLeftRight,
  Camera,
  Columns2,
  SquareSplitHorizontal,
  SquareSplitVertical,
  X,
} from 'lucide-react'
import { tc, clamp } from './model.ts'
import type { Reference, CompareControl } from './reference.tsx'
import './reference-view.css'

type Layout = Reference['layout']
const names = { vertical: '좌우 분할', horizontal: '상하 분할', side: '나란히 보기' }
export function ReferenceView({
  match,
  value,
  change,
  seek,
  total,
}: {
  match: () => void
  value: Reference
  change: (c: CompareControl) => void
  seek: (f: number) => void
  total: number
}) {
  const { image, layout, swap, frame, half } = value
  const mount = useRef<HTMLDivElement>(null)
  const [drag, preview] = useState<number>()
  const percent = drag ?? value.position
  const horizontal = layout === 'horizontal'
  const side = layout === 'side'
  useLayoutEffect(() => {
    const holder = mount.current
    if (!holder) return
    image.setAttribute('aria-label', '기준 프레임')
    holder.replaceChildren(image)
    return () => image.remove()
  }, [image])
  const set = (patch: Partial<CompareControl>) => change({ type: 'comparison', action: 'layout', ...patch })
  function move(event: PointerEvent<HTMLDivElement>) {
    const bar = event.currentTarget
    if (!bar.hasPointerCapture(event.pointerId)) return
    const rect = bar.parentElement!.getBoundingClientRect()
    const at = horizontal
      ? (event.clientY - rect.top) / rect.height
      : (event.clientX - rect.left) / rect.width
    return clamp(Math.round(100 * at), 0, 100)
  }
  return (
    <div
      className={'reference-view ' + layout + (swap ? ' swap' : '')}
      style={{ '--split': percent + '%', '--aspect': image.width / image.height } as CSSProperties}
    >
      <div className="reference-fit">
        <div ref={mount} className="reference-still" />
        {!side && (
          <div
            className="reference-handle"
            role="slider"
            tabIndex={0}
            aria-label="비교 분할선"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-valuetext={percent + '%'}
            aria-orientation={horizontal ? 'vertical' : 'horizontal'}
            onKeyDown={(e) => {
              const n = e.shiftKey ? 10 : 1
              const next: Record<string, number> = {
                ArrowLeft: percent - n,
                ArrowUp: percent - n,
                ArrowRight: percent + n,
                ArrowDown: percent + n,
                Home: 0,
                End: 100,
              }
              if (Object.hasOwn(next, e.key)) {
                e.stopPropagation()
                e.preventDefault()
                set({ position: clamp(next[e.key], 0, 100) })
              }
            }}
            onPointerDown={(e) => {
              if (e.button === 0) e.currentTarget.setPointerCapture(e.pointerId)
            }}
            onPointerMove={(e) => {
              const p = move(e)
              if (p !== undefined) preview(p)
            }}
            onPointerUp={(e) => {
              const p = move(e)
              if (p !== undefined) set({ position: p })
              preview(undefined)
            }}
            onLostPointerCapture={() => preview(undefined)}
            onDoubleClick={(e) => {
              e.stopPropagation()
              set({ position: 50 })
            }}
          >
            <span />
          </div>
        )}
      </div>
      <div
        role="group"
        className="reference-tools"
        aria-label="화면 비교"
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <button
          className="reference-time"
          aria-label="기준 시각으로 이동"
          title="기준 시각으로 이동"
          disabled={frame >= total}
          onClick={() => seek(frame)}
        >
          기준{' '}
          <time>
            {tc(frame)}
            {half ? ' +½' : ''}
          </time>
        </button>
        {(
          [
            ['vertical', SquareSplitHorizontal],
            ['horizontal', SquareSplitVertical],
            ['side', Columns2],
          ] as const
        ).map(([mode, Icon]) => (
          <button
            key={mode}
            aria-label={names[mode]}
            title={names[mode]}
            aria-pressed={layout === mode}
            onClick={() => set({ layout: mode as Layout })}
          >
            <Icon size={14} />
          </button>
        ))}
        <button
          aria-label="기준과 현재 위치 교환"
          title="기준과 현재 위치 교환"
          aria-pressed={swap}
          onClick={() => set({ swap: !swap })}
        >
          <ArrowLeftRight size={14} />
        </button>
        <button
          aria-label="기준 화면에 색 맞추기"
          title="기준 화면에 색 맞추기"
          className="color-match-open"
          onClick={match}
        >
          <Pipette size={14} />
          <span>색 맞추기</span>
        </button>
        <button
          aria-label="현재 화면으로 기준 교체"
          title="현재 화면으로 기준 교체"
          onClick={() => change({ type: 'comparison', action: 'capture' })}
        >
          <Camera size={14} />
        </button>
        <button
          aria-label="비교 닫기"
          title="비교 닫기 (Shift+B)"
          onClick={() => change({ type: 'comparison', action: 'close' })}
        >
          <X size={15} />
        </button>
      </div>
    </div>
  )
}
