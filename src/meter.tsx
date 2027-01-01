import { useLayoutEffect, useRef } from 'react'
import type { Monitor } from './playback.ts'
export function Meter({ engine, large = false }: { engine: Monitor; large?: boolean }) {
  const meter = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = meter.current!
    const bars = el.querySelectorAll('i')
    const levels = [0, 0]
    let peak = 0,
      prev = ''
    function draw(l: number, r: number, reset = false) {
      const now = Math.max(l, r)
      if (now > peak) peak = now
      if (reset && large) peak = 0
      for (let ch = 0; ch < 2; ch++) {
        const v = (levels[ch] = reset ? 0 : Math.max(ch ? r : l, levels[ch] * 0.86))
        bars[ch].style.transform = 'scaleX(' + Math.min(1, Math.max(0, 1 + (20 * Math.log10(v)) / 60)) + ')'
        bars[ch].style.background = v >= 1 ? '#ff766e' : v > 0.65 ? '#e6c16a' : '#68dfbe'
      }
      if (large) {
        const label = peak ? (20 * Math.log10(peak)).toFixed(1) + ' dBFS' : '−∞ dBFS'
        if (label !== prev) {
          el.querySelector('b')!.textContent = label
          prev = label
        }
        el.classList.toggle('overload', peak >= 1)
      }
    }
    engine.meters.add(draw)
    return () => {
      engine.meters.delete(draw)
    }
  }, [engine, large])
  return (
    <div ref={meter} className={'meters' + (large ? ' large' : '')} aria-label="마스터 피크">
      <div>
        <span>
          <i />
        </span>
        <span>
          <i />
        </span>
      </div>
      {large && <b>−∞ dBFS</b>}
    </div>
  )
}
