import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { MixerPreview } from './mixer-preview.ts'
import { Meter } from './meter.tsx'
import { SlidersVertical, RotateCcw, Play, Pause } from 'lucide-react'
import { layout } from './tracks.ts'
import { flat, type Strip, type MixerEdit } from './mixer.ts'
import type { Monitor } from './playback.ts'
import { Icon, Modal, NumberBox, fill } from './ui.tsx'
import type { Project, Range } from './model.ts'
import type { Sources } from './media.ts'
import { LoudnessPanel } from './loudness-ui.tsx'

function Fader({
  label,
  value,
  min,
  max,
  preview,
  audition,
  change,
}: {
  label: string
  value: number
  min: number
  max: number
  preview: MixerPreview
  audition: (value: number) => void
  change: (n: number) => void
}) {
  const [n, set] = useState(value)
  useLayoutEffect(() => set(value), [value])
  const active = useRef(false)
  const canceled = useRef(false)
  function commit(v: number) {
    if (!active.current) return
    active.current = false
    preview.finish(v === value)
    if (v !== value) change(v)
  }
  function cancel() {
    active.current = false
    canceled.current = true
    set(value)
    preview.finish(true)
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
        onPointerDown={() => {
          canceled.current = false
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && active.current) {
            e.preventDefault()
            e.stopPropagation()
            cancel()
          } else if (e.key !== 'Escape') canceled.current = false
        }}
        onPointerCancel={cancel}
        onChange={(e) => {
          if (canceled.current) {
            e.target.value = String(value)
            return
          }
          active.current = true
          const v = +e.target.value
          set(v)
          audition(v)
        }}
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
  loop,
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
  loop?: Range
  files: Sources
  seek: (frame: number) => void
  engine: Monitor
  play: () => void
  playing: boolean
  act: (a: MixerEdit) => void
  close: () => void
}) {
  const preview = useMemo(() => new MixerPreview(p, engine, loop), [p, engine, loop?.a, loop?.b])
  useLayoutEffect(() => () => preview.finish(true), [preview])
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
                preview={preview}
                audition={(gain) => preview.move({ type: 'mixer', bus, patch: { gain } })}
                change={(gain) => patch({ gain })}
              />
              <Fader
                min={-100}
                max={100}
                label={name + ' 밸런스'}
                value={x.balance}
                preview={preview}
                audition={(balance) => preview.move({ type: 'mixer', bus, patch: { balance } })}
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
          <SlidersVertical size={14} /> 재생하면서 게인과 밸런스를 조절하세요. 드래그 중 Esc를 누르면 원래
          값으로 돌아갑니다. 출력 코덱에 따라 피크가 달라질 수 있습니다.
        </p>
      </div>
    </Modal>
  )
}
