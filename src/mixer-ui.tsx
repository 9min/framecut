import { useLayoutEffect, useRef, useState } from 'react'
import { SlidersVertical, RotateCcw, Play, Pause } from 'lucide-react'
import { layout } from './tracks.ts'
import { flat, type Strip, type MixerEdit } from './mixer.ts'
import type { Monitor } from './playback.ts'
import { Icon, Modal, NumberBox, fill } from './ui.tsx'
import type { Project, Range } from './model.ts'
import type { Sources } from './media.ts'
import { LoudnessPanel } from './loudness-ui.tsx'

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
function Fader({
  label,
  value,
  min,
  max,
  change,
}: {
  label: string
  value: number
  min: number
  max: number
  change: (n: number) => void
}) {
  const [n, set] = useState(value)
  useLayoutEffect(() => set(value), [value])
  function commit(v: number) {
    if (v !== value) change(v)
  }
  return (
    <div className="fader">
      <input
        aria-label={label}
        type="range"
        min={min}
        max={max}
        step={max === 12 ? 0.1 : 1}
        value={n}
        style={fill((100 * (n - min)) / (max - min))}
        onChange={(e) => set(+e.target.value)}
        onPointerUp={(e) => commit(+e.currentTarget.value)}
        onKeyUp={(e) => commit(+e.currentTarget.value)}
        onBlur={(e) => commit(+e.target.value)}
        onDoubleClick={() => change(0)}
      />
      <NumberBox
        label={label + ' 값'}
        value={n}
        min={min}
        max={max}
        change={change}
        unit={max === 12 ? 'dB' : ''}
      />
    </div>
  )
}
export function MixerPanel({
  p,
  range,
  files,
  seek,
  engine,
  play,
  playing,
  act,
  close,
}: {
  p: Project
  range?: Range
  files: Sources
  seek: (frame: number) => void
  engine: Monitor
  play: () => void
  playing: boolean
  act: (a: MixerEdit) => void
  close: () => void
}) {
  return (
    <Modal title="오디오 트랙 믹서" close={close}>
      <div className="mix-board">
        <div className="mix-preview">
          <Icon icon={playing ? Pause : Play} label={playing ? '믹서 정지' : '믹서 재생'} onClick={play} />
          <Meter engine={engine} large />
        </div>
        <div className="bus-label">
          <span>트랙</span>
          <span>게인</span>
          <span>밸런스　L / R</span>
          <span>음소거 · 솔로</span>
        </div>
        {([...layout(p).order, 'master'] as const).map((bus) => {
          const x = p.mixer?.[bus] ?? flat
          const patch = (patch: Partial<Strip>) => act({ type: 'mixer', bus, patch })
          const name = bus === 'master' ? '마스터' : bus
          return (
            <fieldset key={bus} disabled={bus !== 'master' && p.locks[bus]}>
              <strong title={bus === 'master' ? name : p.tracks?.names[bus] || name}>{name}</strong>
              <Fader
                min={-60}
                max={12}
                label={name + ' 게인'}
                value={x.gain}
                change={(gain) => patch({ gain })}
              />
              <Fader
                min={-100}
                max={100}
                label={name + ' 밸런스'}
                value={x.balance}
                change={(balance) => patch({ balance })}
              />
              <div className="bus-buttons">
                <button
                  aria-label={name + ' 소리 끄기'}
                  aria-pressed={x.mute}
                  onClick={() => patch({ mute: !x.mute })}
                >
                  M
                </button>
                {bus !== 'master' && (
                  <button
                    aria-label={name + ' 솔로'}
                    aria-pressed={x.solo}
                    onClick={() => patch({ solo: !x.solo })}
                  >
                    S
                  </button>
                )}
                <Icon icon={RotateCcw} label={name + ' 믹서 초기화'} size={14} onClick={() => patch(flat)} />
              </div>
            </fieldset>
          )
        })}
        <LoudnessPanel
          p={p}
          range={range}
          files={files}
          seek={seek}
          apply={(gain) => act({ type: 'mixer', bus: 'master', patch: { gain } })}
        />
        <p>
          <SlidersVertical size={14} /> 재생 중에도 게인과 밸런스를 조절할 수 있습니다. 출력 코덱에 따라 최종
          피크가 달라질 수 있습니다.
        </p>
      </div>
    </Modal>
  )
}
