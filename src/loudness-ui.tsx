import { useLayoutEffect, useRef, useState } from 'react'
import { AudioLines, LocateFixed } from 'lucide-react'
import { duration, tc, type Project, type Range } from './model.ts'
import { loudnessGain, unit, type Reading } from './loudness.ts'
import { NumberBox } from './ui.tsx'
import type { Sources } from './media.ts'
import { measureMaster } from './analyze.ts'
import './loudness.css'

type Props = {
  p: Project
  files: Sources
  range?: Range
  seek: (frame: number) => void
  apply: (gain: number) => void
}

export function History({ r, target, seek }: { r: Reading; target?: number; seek: (frame: number) => void }) {
  const [index, point] = useState<number>()
  const n = r.history.length
  const locate = (el: HTMLElement, x: number) => {
    const box = el.getBoundingClientRect()
    return Math.max(0, Math.min(n - 1, Math.floor(((x - box.left) * n) / box.width)))
  }
  const label = index === undefined ? '' : tc(r.frames[index]) + ' · ' + unit(r.history[index]) + ' LUFS'
  return (
    <button
      type="button"
      className="loud-history"
      aria-label="순간 음량 그래프에서 이동"
      title="좌우 방향키로 탐색하고 Enter로 이동"
      onFocus={() => point(0)}
      onBlur={() => point(undefined)}
      onPointerMove={(e) => point(locate(e.currentTarget, e.clientX))}
      onPointerLeave={() => point(undefined)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault()
          e.stopPropagation()
          point(Math.min(n - 1, Math.max(0, (index ?? 0) + (e.key === 'ArrowLeft' ? -1 : 1))))
        }
      }}
      onClick={(e) => {
        const i = e.detail ? locate(e.currentTarget, e.clientX) : (index ?? 0)
        point(i)
        seek(r.frames[i])
      }}
    >
      <svg className="loud-trace" viewBox="0 0 540 52" preserveAspectRatio="none" aria-hidden="true">
        {r.history.map((v, i) => {
          const h = v === null ? 0 : Math.min(52, Math.max(0, 52 + v))
          return <rect key={i} x={(540 * i) / n} width={Math.max(1, 540 / n - 1)} y={52 - h} height={h} />
        })}
        {target !== undefined && <path d={'M0 ' + -target + 'h540'} />}
        {index !== undefined && (
          <line x1={(540 * (index + 0.5)) / n} x2={(540 * (index + 0.5)) / n} y1={0} y2={52} stroke="white" />
        )}
      </svg>
      {index !== undefined && (
        <span aria-live="polite" style={index > n / 2 ? { left: 5 } : { right: 5 }}>
          {label}
        </span>
      )}
    </button>
  )
}

export function LoudnessPanel({ p, files, range, seek, apply }: Props) {
  const [span, limit] = useState(false)
  const [reading, setReading] = useState<Reading>()
  const [progress, setProgress] = useState<number>()
  const [error, fail] = useState('')
  const [target, setTarget] = useState(-16)
  const [ceiling, setCeiling] = useState(-1)
  const controller = useRef<AbortController | null>(null)
  const selected = span ? range : undefined
  const running = progress !== undefined
  useLayoutEffect(() => {
    setReading(undefined)
    setProgress(undefined)
    fail('')
    return () => controller.current?.abort()
  }, [p, selected?.a, selected?.b])

  async function scan() {
    controller.current?.abort()
    const job = (controller.current = new AbortController())
    setProgress(0)
    setReading(undefined)
    fail('')
    try {
      const result = await measureMaster(p, files, job.signal, selected, setProgress)
      if (!job.signal.aborted) setReading(result.reading)
    } catch (e) {
      if (!job.signal.aborted) fail(e instanceof Error ? e.message : '마스터 음량을 측정할 수 없습니다.')
    } finally {
      if (controller.current === job) setProgress(undefined)
    }
  }
  const r = reading
  const preview = r && !selected ? loudnessGain(p, r, target, ceiling) : undefined
  const over = r?.truePeak != null && r.truePeak > ceiling
  return (
    <section className="loudness" aria-label="마스터 음량 측정">
      <div className="loud-bar">
        <AudioLines size={16} />
        <strong>마스터 음량</strong>
        {range ? (
          <select
            aria-label="음량 측정 범위"
            value={span ? 'range' : 'whole'}
            disabled={running}
            onChange={(e) => limit(e.target.value === 'range')}
          >
            <option value="whole">전체 시퀀스</option>
            <option value="range">IN – OUT</option>
          </select>
        ) : (
          <small>전체 시퀀스</small>
        )}
        {running ? (
          <button className="secondary" onClick={() => controller.current?.abort()}>
            측정 취소
          </button>
        ) : (
          <button className="secondary" disabled={!duration(p)} onClick={() => void scan()}>
            {r ? '다시 측정' : '음량 측정'}
          </button>
        )}
      </div>
      {running && <progress aria-label="음량 분석 중" value={progress} max={1} />}
      {error && <p role="alert">{error}</p>}
      {!r && !running && !error && (
        <small>믹서가 반영된 스테레오 신호에서 통합 음량과 트루 피크를 측정합니다.</small>
      )}
      {r && (
        <>
          <div className="loud-values" aria-live="polite">
            <div>
              통합 음량
              <strong data-level="integrated">
                {unit(r.integrated)} <small>LUFS</small>
              </strong>
            </div>
            <div>
              순간 최대
              <strong data-level="momentary">
                {unit(r.momentary)} <small>LUFS</small>
              </strong>
            </div>
            <div>
              트루 피크
              <strong className={over ? 'hot' : ''} data-level="peak">
                {unit(r.truePeak)} <small>dBTP</small>
              </strong>
            </div>
          </div>
          {r.integrated !== null && <History r={r} target={target} seek={seek} />}
          <div className="loud-cue">
            <small>
              {tc(r.range.a)} – {tc(r.range.b)} · 샘플 피크 {unit(r.samplePeak)} dBFS
            </small>
            {r.peakFrame !== null && (
              <button className="quiet" onClick={() => seek(r.peakFrame!)} aria-label="트루 피크로 이동">
                <LocateFixed size={13} />
                피크 {tc(r.peakFrame)}
              </button>
            )}
          </div>
          {r.integrated === null ? (
            <p>
              {r.truePeak === null
                ? '들리는 소리가 없습니다. 음소거와 솔로 설정을 확인하세요.'
                : r.range.b - r.range.a < 12
                  ? '통합 음량을 측정하려면 12프레임 이상이 필요합니다.'
                  : '음량 측정 기준보다 조용합니다.'}
            </p>
          ) : selected ? (
            <p>게인 조정은 전체 시퀀스를 측정한 뒤에 사용할 수 있습니다.</p>
          ) : (
            preview && (
              <>
                <div className="loud-goal">
                  <NumberBox
                    label="목표 통합 음량"
                    prefix="목표"
                    min={-36}
                    max={-5}
                    unit="LUFS"
                    value={target}
                    change={setTarget}
                  />
                  <NumberBox
                    label="트루 피크 상한"
                    prefix="상한"
                    min={-12}
                    max={0}
                    unit="dBTP"
                    value={ceiling}
                    change={setCeiling}
                  />
                  <button
                    className="primary"
                    disabled={preview.unsafe || preview.current === preview.gain}
                    onClick={() => apply(preview.gain)}
                  >
                    마스터 게인 적용
                  </button>
                </div>
                <p className="loud-result" aria-live="polite">
                  {preview.unsafe ? (
                    '게인 한도를 넘습니다. 클립 음량을 먼저 낮추세요.'
                  ) : (
                    <>
                      게인 {unit(preview.current)} → {unit(preview.gain)} dB · 예상 {unit(preview.expected)}{' '}
                      LUFS / {unit(preview.peak)} dBTP{preview.limited && ' · 피크 또는 게인 한도 우선'}
                    </>
                  )}
                </p>
              </>
            )
          )}
        </>
      )}
    </section>
  )
}
