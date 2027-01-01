import { useEffect, useRef, useState } from 'react'
import { Activity, TriangleAlert, X } from 'lucide-react'
import { tc } from './model.ts'
import { proxyRate } from './proxy-format.ts'
import type { useProxies } from './proxy.tsx'
import type { Monitor, PreviewRate } from './playback.ts'
import './playback-health.css'

export function playbackReport(engine: Monitor, id: string) {
  const {
    projectId,
    rate,
    resolution,
    drawn,
    missed,
    firstMissed,
    maxGap,
    underruns,
    starved,
    cycles,
    handoffs,
  } = engine.stats
  if (projectId !== id || !projectId) return null
  return { rate, resolution, drawn, missed, firstMissed, maxGap, underruns, starved, cycles, handoffs }
}

type Props = {
  compare: () => void
  comparison: boolean
  showColor: boolean
  changeColor: (on: boolean) => void
  proxies: ReturnType<typeof useProxies>['manager']
  manageProxies: () => void
  engine: Monitor
  id: string
  playing: boolean
  rate: PreviewRate
  changeRate: (rate: PreviewRate) => void
  quality: number
  total: number
  resize: (n: number) => void
  seek: (n: number) => void
}

export function PlaybackHealth({
  compare,
  comparison,
  showColor,
  changeColor,
  engine,
  id,
  playing,
  rate,
  changeRate,
  quality,
  total,
  resize,
  seek,
  proxies,
  manageProxies,
}: Props) {
  const [open, setOpen] = useState(false)
  const [, refresh] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const reading = playbackReport(engine, id)
  const warn = !!reading && (reading.missed > 0 || reading.underruns > 0 || reading.maxGap >= 100)
  const active = !!reading?.drawn
  const lower = [720, 540, 360].find((n) => n < quality)
  function close() {
    setOpen(false)
    toggle.current?.focus({ preventScroll: true })
  }
  useEffect(() => {
    if (!open) return
    const away = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      close()
    }
    document.addEventListener('pointerdown', away)
    document.addEventListener('focusin', away)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('focusin', away)
      document.removeEventListener('keydown', escape, true)
    }
  }, [open])
  useEffect(() => {
    if (!playing) return
    const timer = window.setInterval(() => {
      const s = engine.stats
      // With the panel closed, update React only when the status icon changes.
      if (open || !!s.drawn !== active || (s.missed > 0 || s.underruns > 0 || s.maxGap >= 100) !== warn)
        refresh((i) => i + 1)
    }, 400)
    return () => clearInterval(timer)
  }, [open, playing, active, warn, engine])
  const state = warn ? '재생 지연 감지' : active ? '프레임 누락 없음' : '재생 대기'
  return (
    <div ref={root} className="playback-health">
      <button
        className="icon"
        type="button"
        ref={toggle}
        aria-label="재생 상태"
        title={'재생 상태 · ' + state}
        aria-expanded={open}
        aria-controls={open ? 'playback-report' : undefined}
        data-signal={warn ? 'warn' : active ? 'ok' : 'idle'}
        onClick={() => setOpen(!open)}
      >
        {warn ? <TriangleAlert size={16} /> : <Activity size={16} />}
      </button>
      {open && (
        <section id="playback-report" aria-label="재생 통계">
          <div className="playback-heading">
            <strong>{playing ? '재생 중' : reading ? '마지막 재생' : '재생 상태'}</strong>
            <span>
              {reading?.resolution || quality}p · {reading?.rate ?? rate} fps
            </span>
            <button className="icon" aria-label="재생 상태 닫기" onClick={close}>
              <X size={15} />
            </button>
          </div>
          <div className="preview-rate" role="group" aria-label="미리보기 프레임 속도">
            <span>미리보기</span>
            {([30, 60] as const).map((n) => (
              <button
                key={n}
                aria-label={'미리보기 ' + n + 'fps'}
                aria-pressed={n === rate}
                onClick={() => changeRate(n)}
              >
                {n} fps
              </button>
            ))}
          </div>
          <p>
            변경하면 재생이 멈춥니다. 편집은 30fps로 유지됩니다.
            {rate === 60 &&
              proxies.enabled &&
              proxies.assets.some((a) => proxies.ready[a.id] && proxyRate(proxies.ready[a.id]) === 30) &&
              ' 30fps 프록시가 있습니다. 원본으로 전환하면 더 많은 화면을 볼 수 있습니다.'}
          </p>
          {reading ? (
            <>
              <dl>
                <dt>캔버스에 그린 프레임</dt>
                <dd data-stat="drawn">{reading.drawn.toLocaleString('ko-KR')}</dd>
                <dt>누락 프레임</dt>
                <dd data-stat="missed" className={reading.missed ? 'warning' : ''}>
                  {reading.missed.toLocaleString('ko-KR')}
                </dd>
                <dt>가장 긴 프레임 간격</dt>
                <dd data-stat="maxGap">{reading.drawn < 2 ? '—' : reading.maxGap.toFixed(1) + ' ms'}</dd>
                <dt>영상 대기열 고갈</dt>
                <dd data-stat="starved">{reading.starved}회</dd>
                <dt>오디오 예약 지연</dt>
                <dd data-stat="underruns" className={reading.underruns ? 'warning' : ''}>
                  {reading.underruns}회
                </dd>
              </dl>
              <p>재생을 시작할 때마다 새로 집계합니다. 실제 화면과 스피커의 출력 지연은 포함하지 않습니다.</p>
              {reading.firstMissed !== null && reading.firstMissed < total && (
                <button
                  className="playback-action"
                  onClick={() => {
                    close()
                    seek(reading.firstMissed!)
                  }}
                >
                  첫 누락 위치로 이동 · {tc(reading.firstMissed)}
                </button>
              )}
              {lower && (
                <button
                  className="playback-action"
                  onClick={() => {
                    close()
                    resize(lower)
                  }}
                >
                  미리보기만 {lower}p로 낮추기
                </button>
              )}
            </>
          ) : (
            <p>재생하면 프레임 누락과 오디오 예약 지연을 여기에서 확인할 수 있습니다.</p>
          )}
          {!!total && (
            <button
              className="playback-action"
              onClick={() => {
                close()
                compare()
              }}
            >
              {comparison ? '화면 비교 닫기' : '현재 화면 고정하고 비교'} · Shift+B
            </button>
          )}
          {!!total && (
            <button
              className="playback-action"
              onClick={() => {
                close()
                changeColor(!showColor)
              }}
            >
              미리보기 색 보정 {showColor ? '끄기' : '켜기'} · Shift+G
            </button>
          )}
          {!showColor && <p>색상과 LUT만 잠시 껐습니다. 내보낼 때는 보정이 적용됩니다.</p>}
          {!!proxies.assets.length && (
            <button
              className="playback-action"
              onClick={() => {
                close()
                manageProxies()
              }}
            >
              프록시 관리 · {proxies.assets.filter((a) => proxies.ready[a.id]).length} /{' '}
              {proxies.assets.length} 준비됨
            </button>
          )}
        </section>
      )}
    </div>
  )
}
