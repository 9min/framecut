import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Check, Eye, Pipette } from 'lucide-react'
import { clamp, fitAspect, stop, tc, type Clip, type Project } from './model.ts'
import type { Sources } from './media.ts'
import type { Reference } from './reference.tsx'
import { suggestColor } from './analyze.ts'
import { Modal, fill } from './ui.tsx'
import type { MatchMode, ColorChange, ColorResult } from './match-color.ts'
import './match-color.css'

function FrameImage({ image, label }: { image: HTMLCanvasElement | ImageData; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const c = ref.current,
      ctx = c?.getContext('2d')
    if (!c || !ctx) return
    if (image instanceof ImageData) ctx.putImageData(image, 0, 0)
    else ctx.drawImage(image, 0, 0)
  }, [image])
  return <canvas ref={ref} width={image.width} height={image.height} aria-label={label} />
}
const display = (n: number) => (n > 0 ? '+' : '') + Number(n.toFixed(2))
const options = { all: '색과 노출', color: '색만', light: '노출만' }
const controls = { temperature: '색온도', tint: '색조', exposure: '노출 EV' }
type Props = {
  p: Project
  item: Clip
  head: number
  files: Sources
  reference: Reference
  close: () => void
  apply: (patch: ColorChange, f: number) => void
}

export function MatchColorDialog({ p, item, head, files, reference, close, apply }: Props) {
  const frame = clamp(head, item.start, stop(item) - 1)
  const [mode, choose] = useState<MatchMode>('all')
  const [strength, amount] = useState(100)
  const [original, show] = useState(false)
  const [result, accept] = useState<ColorResult>()
  const [previous, cache] = useState<ImageData>()
  const [error, report] = useState('')
  const [attempt, retry] = useState(0)
  const [w, h] = fitAspect(p.ratio, 270)
  const ref = useMemo(() => {
    const c = new OffscreenCanvas(w, h)
    const ctx = c.getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(reference.image, 0, 0, w, h)
    return ctx.getImageData(0, 0, w, h)
  }, [w, h, reference.image])
  useLayoutEffect(() => {
    report('')
    accept(undefined)
    show(false)
    const job = new AbortController()
    const wait = setTimeout(async () => {
      try {
        const preview = await suggestColor(
          p,
          files,
          { type: 'colorFrames', id: item.id, frame, reference: ref, mode, strength },
          job.signal,
        )
        if (!job.signal.aborted) {
          cache(preview.after)
          accept(preview)
        }
      } catch (e) {
        if (!job.signal.aborted) report((e as Error).message)
      }
    }, 100)
    return () => {
      clearTimeout(wait)
      job.abort()
    }
  }, [p, item.id, frame, files, ref, mode, strength, attempt])
  return (
    <Modal title="기준 화면에 색 맞추기" close={close}>
      <div className="match-color">
        <div className="match-stills">
          <figure>
            <figcaption>
              <span>기준 화면</span>
              <time>
                {tc(reference.frame)}
                {reference.half ? ' +½' : ''}
              </time>
            </figcaption>
            <FrameImage label="고정한 기준 화면" image={ref} />
          </figure>
          <figure>
            <figcaption>
              <span>
                {item.lane} · {original ? '적용 전' : '적용 후'}
              </span>
              <time>{tc(frame)}</time>
            </figcaption>
            {result ? (
              <FrameImage
                label={original ? '기존 보정' : '추천 보정'}
                image={original ? result.before : result.after}
              />
            ) : previous && !error ? (
              <div className="match-refresh" aria-busy="true">
                <FrameImage label="이전 보정" image={previous} />
                <small role="status">다시 계산 중</small>
              </div>
            ) : (
              <div className="match-wait" style={{ aspectRatio: w + '/' + h }} role="status">
                {error || '색과 밝기를 비교하고 있습니다.'}
              </div>
            )}
          </figure>
        </div>
        <div className="match-controls">
          <div role="group" aria-label="보정 방식">
            {(Object.keys(options) as MatchMode[]).map((k) => (
              <button key={k} aria-pressed={mode === k} onClick={() => choose(k)}>
                {options[k]}
              </button>
            ))}
          </div>
          <label>
            강도
            <input
              type="range"
              min={1}
              max={100}
              step={1}
              value={strength}
              style={fill(((strength - 1) * 100) / 99)}
              aria-label="색 맞춤 강도"
              onChange={(e) => amount(+e.target.value)}
            />
            <b>{strength}%</b>
          </label>
          <button
            className="secondary"
            disabled={!result}
            aria-pressed={original}
            onClick={() => show(!original)}
          >
            <Eye size={15} /> 적용 전 보기
          </button>
        </div>
        <div className="match-numbers" aria-live="polite">
          {(Object.keys(controls) as (keyof typeof controls)[]).map((k) => (
            <div key={k}>
              <span>{controls[k]}</span>
              <b>{display(item[k] ?? 0)}</b>
              <ArrowRight size={13} />
              <strong>{result ? display(result.patch[k] ?? 0) : '—'}</strong>
            </div>
          ))}
        </div>
        <p>
          <Pipette size={14} />
          <span>
            선택한 {item.adjustment ? '조정 레이어' : item.sequence ? '시퀀스 배치' : '클립'} 전체에
            적용합니다.{' '}
            {result?.patch.highlights !== undefined
              ? '디테일을 보호하기 위해 밝은 영역을 ' +
                display(item.highlights ?? 0) +
                '에서 ' +
                display(result.patch.highlights) +
                '까지 조정합니다.'
              : result?.protectedRange
                ? '밝거나 어두운 영역의 디테일을 보호하기 위해 강도를 낮췄습니다.'
                : result?.limited
                  ? '과도한 변화를 줄이기 위해 보정량을 제한했습니다.'
                  : '구도가 비슷한 장면끼리 비교하면 더 정확합니다.'}
          </span>
        </p>
        <footer>
          <button className="secondary" onClick={close}>
            취소
          </button>
          {error ? (
            <button className="secondary" onClick={() => retry(attempt + 1)}>
              다시 시도
            </button>
          ) : (
            <button
              className="primary"
              disabled={!result}
              onClick={() => result && apply(result.patch, frame)}
            >
              <Check size={15} />색 맞춤 적용
            </button>
          )}
        </footer>
      </div>
    </Modal>
  )
}
