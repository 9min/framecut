import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, SkipBack, SkipForward, ScanEye, ChevronDown } from 'lucide-react'
import { clamp, tc, fitAspect, type Project } from './model.ts'
import { editTicks, outputTiming, type FrameRate, displayDuration } from './output-rates.ts'
import { edition } from './language-delivery.ts'
import { renderSources } from './render-sources.ts'
import type { Inspection } from './inspect-output.worker.ts'
import type { Sources } from './media.ts'
import { Icon, fill } from './ui.tsx'
import './inspect-output.css'
import { OutputPictures } from './output-pictures.ts'

type Props = {
  p: Project
  sources: Sources
  a: number
  b: number
  head: number
  size: number
  fps: FrameRate
  lanes: Parameters<typeof edition>[2][]
  initial?: number
}
export function InspectOutput({ p, sources, a, b, head, size, fps, lanes, initial }: Props) {
  const [open, setOpen] = useState(initial !== undefined)
  const inspect = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (open) inspect.current?.scrollIntoView({ block: 'nearest' })
  }, [open])
  const { count, ticks } = outputTiming(fps, b - a)
  const [at, seek] = useState(() =>
    initial === undefined ? head * editTicks : a * editTicks + (initial - 1) * ticks,
  )
  const [chosen, choose] = useState(lanes[0])
  const lane = lanes.includes(chosen) ? chosen : lanes[0]
  const index = clamp(Math.floor((at - a * editTicks) / ticks), 0, count - 1)
  const set = (i: number) => seek(a * editTicks + clamp(i, 0, count - 1) * ticks)
  const edit = a + (index * ticks) / editTicks
  const view = useMemo(() => (lane ? edition(p, { a, b }, lane).project : p), [p, lane, a, b])
  return (
    <div className="check-picture" ref={inspect}>
      <button className="check-heading" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ScanEye size={16} />
        출력 프레임 확인
        <ChevronDown size={14} />
      </button>
      {open && (
        <>
          <InspectionScreen p={view} sources={sources} size={size} fps={fps} a={a} b={b} index={index} />
          <div className="check-time">
            <span>
              출력 <b>{displayDuration(index * ticks)}</b>
            </span>
            <span>
              편집 <b>{tc(Math.floor(edit))}</b>
              {edit % 1 !== 0 ? ' +' + Number((edit % 1).toFixed(5)) + 'f' : ''}
            </span>
          </div>
          <input
            aria-label="출력 확인 위치"
            min={1}
            max={count}
            type="range"
            value={index + 1}
            style={fill((index * 100) / Math.max(1, count - 1))}
            onChange={(e) => set(Number(e.target.value) - 1)}
          />
          <div className="check-step">
            <Icon
              icon={SkipBack}
              size={14}
              label="첫 출력 프레임"
              disabled={index === 0}
              onClick={() => set(0)}
            />
            <Icon
              icon={ChevronLeft}
              label="이전 출력 프레임"
              disabled={index === 0}
              onClick={() => set(index - 1)}
            />
            <input
              key={index}
              aria-label="출력 프레임 번호"
              type="number"
              min={1}
              max={count}
              defaultValue={index + 1}
              onBlur={(e) => {
                const v = e.currentTarget.valueAsNumber
                if (Number.isSafeInteger(v) && v >= 1 && v <= count) set(v - 1)
                else e.currentTarget.value = String(index + 1)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
              }}
            />
            <span>/ {count.toLocaleString('ko-KR')}</span>
            <Icon
              icon={ChevronRight}
              label="다음 출력 프레임"
              disabled={index === count - 1}
              onClick={() => set(index + 1)}
            />
            <Icon
              icon={SkipForward}
              size={14}
              label="마지막 출력 프레임"
              disabled={index === count - 1}
              onClick={() => set(count - 1)}
            />
          </div>
          {lanes.length > 0 && (
            <label>
              확인할 자막
              <select
                aria-label="확인할 자막"
                value={lane}
                onChange={(e) => choose(e.target.value as typeof chosen)}
              >
                {lanes.map((v) => (
                  <option key={v} value={v}>
                    {v === 'clean' ? '자막 없음' : v}
                  </option>
                ))}
              </select>
            </label>
          )}
          <small>{fps} fps · 원본으로 합성한 인코딩 전 화면입니다.</small>
        </>
      )}
    </div>
  )
}
export function InspectionScreen({
  p,
  sources,
  a,
  b,
  fps,
  size,
  index,
  label = '인코딩 전 화면',
}: Pick<Props, 'p' | 'sources' | 'a' | 'b' | 'fps' | 'size'> & { index: number; label?: string }) {
  const screen = useRef<HTMLCanvasElement>(null)
  const active = useRef<Worker | null>(null)
  const [pictures] = useState(() => new OutputPictures<ImageBitmap>())
  const wanted = useRef(-1)
  const [state, show] = useState<{ key: object; index: number; error?: string }>()
  const config = useMemo(() => {
    return { ...renderSources(p, sources), a, b, fps, size } satisfies Inspection
  }, [p, sources, a, b, fps, size])
  useLayoutEffect(() => {
    const worker = new Worker(new URL('./inspect-output.worker.ts', import.meta.url), { type: 'module' })
    active.current = worker
    worker.onmessage = ({ data }) => {
      const { index, error, bitmap } = data
      if (worker !== active.current || wanted.current !== index) {
        bitmap?.close()
        return
      }
      if (bitmap) {
        screen.current?.getContext('2d', { alpha: false })?.drawImage(bitmap, 0, 0)
        pictures.keep(index, bitmap)
      }
      show({ key: config, index, error })
    }
    worker.onerror = () => show({ key: config, index: wanted.current, error: '프레임을 열 수 없습니다.' })
    worker.postMessage(config)
    return () => {
      active.current = null
      worker.terminate()
      pictures.clear()
    }
  }, [config, pictures])
  useLayoutEffect(() => {
    wanted.current = index
    const bitmap = pictures.read(index)
    if (bitmap) {
      screen.current?.getContext('2d', { alpha: false })?.drawImage(bitmap, 0, 0)
      show({ key: config, index })
      return
    }
    const request = requestAnimationFrame(() => active.current?.postMessage(index))
    return () => cancelAnimationFrame(request)
  }, [index, config, pictures])
  const ready = state?.key === config && state.index === index
  const [width, height] = fitAspect(p.ratio, Math.min(size, 540))
  return (
    <div className="check-canvas" aria-busy={!ready}>
      <canvas
        ref={screen}
        width={width}
        height={height}
        data-output={ready && !state.error ? index + 1 : undefined}
        aria-label={label}
      />
      {(!ready || state.error) && (
        <span role={ready ? 'alert' : undefined}>{ready ? state.error : '합성 중…'}</span>
      )}
    </div>
  )
}
