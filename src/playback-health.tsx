import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Activity, TriangleAlert } from 'lucide-react'
import { deferred } from './deferred.tsx'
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

export type HealthProps = {
  prepare: (clear?: boolean) => void
  hasRange: boolean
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

const Detail = deferred(
  () => import('./playback-detail.tsx').then((m) => m.PlaybackDetail),
  (state, retry) => {
    if (state === 'failed')
      return (
        <section id="playback-report" role="alert">
          <p>재생 통계를 열 수 없습니다.</p>
          <button className="playback-action" onClick={retry}>
            통계 다시 시도
          </button>
        </section>
      )
    if (state === 'slow')
      return (
        <section id="playback-report" role="status">
          재생 통계를 여는 중
        </section>
      )
    return null
  },
)
export function PlaybackHealth({ engine, id, ...options }: HealthProps) {
  const { playing } = options
  const cache = useSyncExternalStore(engine.previewCache.subscribe, engine.previewCache.get)
  const [open, setOpen] = useState(false)
  const [, refresh] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const reading = playbackReport(engine, id)
  const warn = !!reading && (reading.missed > 0 || reading.underruns > 0 || reading.maxGap >= 100)
  const active = !!reading?.drawn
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
        data-cache={cache?.state}
        data-signal={warn ? 'warn' : active ? 'ok' : 'idle'}
        onClick={() => setOpen(!open)}
      >
        {warn ? <TriangleAlert size={16} /> : <Activity size={16} />}
      </button>
      {open && <Detail {...options} cache={cache} close={close} reading={reading} />}
    </div>
  )
}
