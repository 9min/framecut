import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import {
  scopeModes,
  scopeNames,
  type ScopeMode,
  type ScopeReading,
  type ScopeRequest,
  type ScopeResult,
} from './scope-types.ts'
import { chroma, scopeWidth } from './scopes.ts'
import { tc } from './model.ts'
import './video-scopes.css'

const help = {
  waveform: '가로축은 화면 위치, 세로축은 밝기입니다. 위쪽은 흰색, 아래쪽은 검은색입니다.',
  parade: '왼쪽부터 빨강, 초록, 파랑의 밝기입니다. 중립색 부분의 높이를 비교하세요.',
  vectorscope: '중앙에서 멀어질수록 채도가 높습니다. 여섯 표시는 순색의 위치입니다.',
  histogram: '왼쪽은 어둡고 오른쪽은 밝습니다. 높이는 각 색상 값의 빈도를 제곱근으로 표시합니다.',
}
const targets = [
  ['R', '#ff7784', 255, 0, 0],
  ['Mg', '#f598ee', 255, 0, 255],
  ['B', '#8ca7ff', 0, 0, 255],
  ['Cy', '#5edbe6', 0, 255, 255],
  ['G', '#73dc96', 0, 255, 0],
  ['Yl', '#f4d36e', 255, 255, 0],
] as const
function VectorGuide() {
  return (
    <svg viewBox="0 0 256 256" aria-hidden="true">
      <g fill="none" stroke="#c9d8ea" strokeOpacity={0.24} strokeWidth={1}>
        {[24, 48, 72, 96].map((r) => (
          <circle key={r} cx="128" cy="128" r={r} />
        ))}
        <path d="M8 128h240M128 8v240" />
      </g>
      {targets.map(([name, color, r, g, b]) => {
        const [x, y] = chroma(r, g, b)
        return (
          <g key={name}>
            <rect x={x - 4} y={y - 4} width="8" height="8" fill="none" stroke={color} />
            <text
              x={128 + (x - 128) * 1.155}
              y={128 + (y - 128) * 1.155 + 4}
              fill={color}
              textAnchor="middle"
              fontSize="12"
            >
              {name}
            </text>
          </g>
        )
      })}
    </svg>
  )
}
const percent = (count: number, total: number) =>
  count && (100 * count) / total < 0.1 ? '<0.1%' : ((100 * count) / total).toFixed(1) + '%'

export function VideoScopes({
  mode,
  change,
  source,
  summary,
}: {
  mode: ScopeMode
  change: (m: ScopeMode | 'off') => void
  source: HTMLCanvasElement | null
  summary: { current: ScopeReading | null }
}) {
  const graph = useRef<HTMLCanvasElement>(null)
  const [result, show] = useState<ScopeReading>()
  const [error, fail] = useState(false)
  const [attempt, retry] = useState(0)
  const vector = mode === 'vectorscope'
  const bars = mode === 'histogram'
  useEffect(() => {
    show(undefined)
    fail(false)
    summary.current = null
    if (!source) return
    let observer: MutationObserver | undefined,
      worker: Worker | undefined,
      surface: OffscreenCanvas | undefined
    let stopped = false,
      busy = false,
      dirty = true,
      due = 0,
      timer = 0,
      serial = 0,
      sent = 0
    const stop = () => {
      stopped = true
      observer?.disconnect()
      worker?.terminate()
      document.removeEventListener('visibilitychange', mark)
      window.clearTimeout(timer)
      summary.current = null
    }
    function problem() {
      if (!stopped) {
        stop()
        fail(true)
      }
    }
    // Respect playback. Only one thumbnail can be in flight and consecutive
    // updates are folded together. Paused frames and hidden tabs use no timer.
    function queue() {
      if (stopped || busy || timer || !dirty || document.hidden) return
      timer = window.setTimeout(send, Math.max(0, due - performance.now()))
    }
    function mark() {
      serial++
      dirty = true
      queue()
    }
    function send() {
      timer = 0
      if (!source || !worker || stopped || document.hidden) return
      const frame = Number(source.dataset.frame)
      dirty = false
      if (!Number.isInteger(frame)) {
        summary.current = null
        show(undefined)
        graph.current?.getContext('2d')?.clearRect(0, 0, 384, 256)
        return
      }
      const w = 256,
        h = Math.max(1, Math.round((w * source.height) / source.width))
      try {
        if (!surface || surface.height !== h) surface = new OffscreenCanvas(w, h)
        const ctx = surface.getContext('2d', { alpha: false })!
        ctx.drawImage(source, 0, 0, w, h)
        const message: ScopeRequest = {
          mode,
          frame,
          half: source.dataset.half === '1',
          image: surface.transferToImageBitmap(),
        }
        sent = serial
        busy = true
        due = performance.now() + 125
        try {
          worker.postMessage(message, [message.image])
        } catch {
          message.image.close()
          problem()
        }
      } catch {
        problem()
      }
    }
    try {
      worker = new Worker(new URL('./scopes.worker.ts', import.meta.url), { type: 'module' })
      worker.onerror = problem
      worker.onmessageerror = problem
      worker.onmessage = ({ data: { width, pixels, reading } }: MessageEvent<ScopeResult>) => {
        if (stopped) return
        busy = false
        if (graph.current && (sent === serial || source.dataset.frame !== undefined)) {
          graph.current.getContext('2d')?.putImageData(new ImageData(pixels, width, 256), 0, 0)
          summary.current = reading
          show(reading)
        }
        queue()
      }
      observer = new MutationObserver(mark)
      observer.observe(source, { attributes: true, attributeFilter: ['data-frame', 'data-half'] })
      document.addEventListener('visibilitychange', mark)
      queue()
    } catch {
      problem()
    }
    return stop
  }, [mode, source, summary, attempt])

  const stats = result?.mode === mode ? result : undefined
  return (
    <section aria-label="영상 스코프" className="video-scopes">
      <div className="scope-head">
        <b>영상 스코프</b>
        <span>SDR · 8비트</span>
        <button type="button" className="icon" aria-label="스코프 닫기" onClick={() => change('off')}>
          <X size={14} />
        </button>
      </div>
      <div className="scope-modes" role="group" aria-label="측정 방식">
        {scopeModes.map((m) => (
          <button key={m} aria-pressed={m === mode} onClick={() => change(m)}>
            {scopeNames[m]}
          </button>
        ))}
      </div>
      {error ? (
        <div role="alert">
          스코프를 그릴 수 없습니다.
          <button className="secondary" onClick={() => retry((n) => n + 1)}>
            다시 시도
          </button>
        </div>
      ) : (
        <>
          <div className={'scope-plot ' + mode}>
            <canvas
              key={mode}
              ref={graph}
              width={scopeWidth(mode)}
              height="256"
              role="img"
              aria-label={scopeNames[mode] + ' 그래프'}
            />
            {vector ? (
              <VectorGuide />
            ) : (
              <div className="scope-grid" aria-hidden="true">
                {[255, 192, 128, 64, 0].map((n) => (
                  <span key={n}>{!bars && n}</span>
                ))}
                {mode === 'parade' && (
                  <div>
                    <b>R</b>
                    <b>G</b>
                    <b>B</b>
                  </div>
                )}
              </div>
            )}
          </div>
          {bars && (
            <div className="histogram-axis">
              <span>0</span>
              <span>64</span>
              <span>128</span>
              <span>192</span>
              <span>255</span>
            </div>
          )}
          <div className="scope-meta">
            <span>미리보기</span>
            <time data-frame-index={stats?.frame}>
              {stats ? tc(stats.frame) + (stats.half ? ' +½' : '') : '—'}
            </time>
          </div>
          <dl>
            <div>
              <dt>최저 밝기</dt>
              <dd>{stats?.min ?? '—'}</dd>
            </div>
            <div>
              <dt>평균</dt>
              <dd>{stats?.mean.toFixed(1) ?? '—'}</dd>
            </div>
            <div>
              <dt>최고 밝기</dt>
              <dd>{stats?.max ?? '—'}</dd>
            </div>
          </dl>
          <div className="scope-limits">
            <span>
              검정 0 <b>{stats ? percent(stats.black, stats.samples) : '—'}</b>
            </span>
            <span>
              흰색 255 <b>{stats ? percent(stats.white, stats.samples) : '—'}</b>
            </span>
          </div>
          <p>{help[mode]}</p>
          <small>자막과 효과를 포함한 축소 화면 기준 · 초당 최대 8회</small>
        </>
      )}
    </section>
  )
}
