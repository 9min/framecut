import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Pipette, Check } from 'lucide-react'
import { balanceFrame } from './analyze.ts'
import { sampleBox, whiteBalance } from './balance.ts'
import { cpuColor } from './color-pipeline.ts'
import { gains } from './tone.ts'
import { clamp, stop, tc, fitAspect, type Clip, type Project } from './model.ts'
import { Modal, fill } from './ui.tsx'
import type { Sources } from './media.ts'
import './balance.css'

type Props = {
  p: Project
  item: Clip
  head: number
  files: Sources
  close: () => void
  apply: (value: { temperature: number; tint: number }, frame: number) => void
}
export function BalanceDialog({ p, item, head, files, close, apply }: Props) {
  const [width, height] = fitAspect(p.ratio, 540)
  const [frame] = useState(() => clamp(head, item.start, stop(item) - 1))
  const [photo, load] = useState<ImageData>()
  const [message, report] = useState('')
  const [size, resize] = useState(3)
  const [point, place] = useState<{ x: number; y: number }>()
  const [preview, show] = useState(false)
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const task = new AbortController()
    balanceFrame(p, item.id, files, frame, task.signal).then(
      (image) => {
        if (!task.signal.aborted) load(image)
      },
      (err) => {
        if (!task.signal.aborted) report(err.message)
      },
    )
    return () => task.abort()
  }, [p, item.id, files, frame])
  const sample = useMemo(() => {
    if (!photo || !point) return
    const pos = { ...point, size }
    const box = sampleBox(photo, pos)
    try {
      return { box, value: whiteBalance(photo, pos) }
    } catch (e) {
      return { box, error: (e as Error).message }
    }
  }, [photo, point, size])
  const value = sample?.value
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx || !photo) return
    if (!preview || !value) {
      ctx.putImageData(photo, 0, 0)
      return
    }
    // Process one local still only on a requested preview. Sampling always
    // uses the original bytes, even after an on/off comparison.
    const result = new ImageData(photo.data.slice(), width, height)
    cpuColor(result.data, undefined, 0, 0, [], -1, 0, gains(value))
    ctx.putImageData(result, 0, 0)
  }, [photo, width, height, preview, value])
  function position(x: number, y: number) {
    show(false)
    place({ x: clamp(Math.round(x * 10) / 10, 0, 100), y: clamp(Math.round(y * 10) / 10, 0, 100) })
  }
  const box = sample?.box
  const delta: Record<string, number[]> = {
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
  }
  return (
    <Modal title="화이트 밸런스" close={close}>
      <div className="balance-dialog">
        <div className="balance-image">
          <button
            className="balance-pick"
            aria-label="중성색 표본 선택"
            aria-describedby="balance-help"
            disabled={!photo}
            style={{ width: 'min(100%, ' + (height > width ? 34 : height === width ? 58 : 108) + 'dvh)' }}
            onClick={(e) => {
              if (!e.detail) {
                position(point?.x ?? 50, point?.y ?? 50)
                return
              }
              const b = e.currentTarget.getBoundingClientRect()
              position((100 * (e.clientX - b.left)) / b.width, (100 * (e.clientY - b.top)) / b.height)
            }}
            onKeyDown={(e) => {
              const d = delta[e.key]
              if (!d) return
              e.preventDefault()
              const rate = e.shiftKey ? 5 : 0.5
              position((point?.x ?? 50) + d[0] * rate, (point?.y ?? 50) + d[1] * rate)
            }}
          >
            <canvas ref={ref} width={width} height={height} />
            {box && (
              <span
                className="balance-area"
                style={{
                  left: (100 * box.left) / width + '%',
                  top: (100 * box.top) / height + '%',
                  width: (100 * (box.right - box.left)) / width + '%',
                  height: (100 * (box.bottom - box.top)) / height + '%',
                }}
              />
            )}
          </button>
          {!photo && !message && <p role="status">표본 화면을 준비하고 있습니다.</p>}
        </div>
        <div className="balance-options">
          <time>
            {tc(frame)} · {item.adjustment ? '아래 영상 합성' : '선택한 클립'}
          </time>
          <h3>
            <Pipette size={16} />
            중성색 선택
          </h3>
          <p id="balance-help">
            빛이 고르게 닿은 회색이나 흰색을 클릭하세요. 방향키로 표본을 옮길 수 있습니다.
          </p>
          <label>
            표본 크기 <b>{size}%</b>
          </label>
          <input
            type="range"
            aria-label="표본 크기"
            min={1}
            max={20}
            value={size}
            style={fill(((size - 1) * 100) / 19)}
            onChange={(e) => {
              show(false)
              resize(+e.target.value)
            }}
          />
          <div className="balance-reading" aria-live="polite">
            {point && (
              <small>
                가로 {point.x}% · 세로 {point.y}%
              </small>
            )}
            <div>
              색온도 <b>{value?.temperature ?? '—'}</b>
            </div>
            <div>
              색조 <b>{value?.tint ?? '—'}</b>
            </div>
          </div>
          {(message || sample?.error || value?.limited) && (
            <p role="alert">
              {message ||
                sample?.error ||
                '보정 범위를 벗어나 한도까지 조절했습니다. 다른 회색을 선택해 보세요.'}
            </p>
          )}
          <p>선택한 대상의 색온도와 색조만 비교합니다. 기존 노출과 LUT는 적용 후 편집 화면에서 확인하세요.</p>
          <button
            className="secondary wide"
            disabled={!value}
            aria-pressed={preview}
            onClick={() => show(!preview)}
          >
            {preview ? '보정 전 보기' : '맞춘 색 미리보기'}
          </button>
          <div className="balance-actions">
            <button className="secondary" onClick={close}>
              취소
            </button>
            <button
              className="primary"
              disabled={!value}
              onClick={() => value && apply({ temperature: value.temperature, tint: value.tint }, frame)}
            >
              <Check size={14} />색 맞추기
            </button>
          </div>
        </div>
      </div>
    </Modal>
  )
}
