import { useEffect, useMemo, useState } from 'react'
import { Play, Pause, Repeat2 } from 'lucide-react'
import { Modal, Icon, fill } from './ui.tsx'
import { duration, fitAspect, edit, tc, type Project, type Clip, type Asset, type Action } from './model.ts'
import { Monitor } from './playback.ts'
import type { Bank } from './media.ts'
export type Take = { clip: Clip; asset: Asset; a: number; b: number; revision: number; cue?: number }
export function Takes({
  take: t,
  p,
  bank,
  close,
  apply,
}: {
  take: Take
  p: Project
  bank: Bank
  close: () => void
  apply: (a: Action) => void
}) {
  const [loop, setLoop] = useState(true)
  const [cue, setCue] = useState(t.cue ?? 0),
    [version, setVersion] = useState(true),
    [playing, setPlaying] = useState(false)
  const [error, setError] = useState(''),
    [position, setPosition] = useState(t.a)
  const playback = useMemo(() => {
    const m = new Monitor()
    m.bank = bank
    return m
  }, [bank])
  const action: Action = { type: 'take', id: t.clip.id, asset: t.asset.id, a: t.a, b: t.b, offset: cue }
  const proposed = useMemo(() => edit(p, action), [p, t, cue])
  const active = version ? proposed : p
  const first = Math.max(0, t.a - 30),
    last = Math.min(duration(p), t.b + 30)
  const [width, height] = fitAspect(p.ratio, 540)
  playback.onTick = setPosition
  playback.onError = (s) => {
    setError(s)
    setPlaying(false)
    playback.onEnd = () => {}
  }
  playback.onEnd = () => {
    if (playing && loop && !error) {
      setPosition(first)
      void playback.play(active, first, last)
    } else setPlaying(false)
  }
  useEffect(() => {
    if (playing) void playback.play(active, position >= last ? first : position, last)
    else playback.seek(active, Math.min(position, last - 1))
    return () => playback.halt()
  }, [active, playback, playing, playing ? 0 : position])
  useEffect(
    () => () => {
      void playback.audio?.close()
    },
    [playback],
  )
  return (
    <Modal title="테이크 비교" close={close}>
      <div className="comparison">
        <p>
          {tc(t.a)} – {tc(t.b)} · 원래 소리 유지
        </p>
        <div className="method">
          {[false, true].map((alt) => (
            <button
              key={String(alt)}
              className={alt === version ? 'current' : ''}
              aria-pressed={alt === version}
              onClick={() => setVersion(alt)}
            >
              {alt ? 'B · ' + t.asset.name : 'A · 원본'}
            </button>
          ))}
        </div>
        <canvas
          aria-label="테이크 미리보기"
          width={width}
          height={height}
          ref={(el) => {
            playback.canvas = el
          }}
        />
        <div className="transport">
          <Icon
            label={playing ? '비교 정지' : '비교 재생'}
            icon={playing ? Pause : Play}
            onClick={() => setPlaying(!playing)}
          />
          <input
            aria-label="비교 시간"
            type="range"
            min={first}
            max={last - 1}
            value={position}
            style={fill((100 * (position - first)) / (last - 1 - first || 1))}
            onChange={(e) => {
              setPlaying(false)
              setPosition(+e.target.value)
            }}
          />
          <span>{tc(position)}</span>
          <Icon icon={Repeat2} label="앞뒤 포함 반복" active={loop} onClick={() => setLoop(!loop)} />
        </div>
        <label>
          후보 시작점
          <input
            aria-label="후보 시작점"
            type="range"
            min={0}
            max={t.asset.frames - (t.b - t.a)}
            style={fill((cue * 100) / Math.max(1, t.asset.frames - t.b + t.a))}
            value={cue}
            onChange={(e) => {
              setPlaying(false)
              setVersion(true)
              setCue(+e.target.value)
            }}
          />
          <span>{tc(cue)}</span>
        </label>
        {error && <p className="warning">{error}</p>}
        <div className="place">
          <button className="secondary" onClick={close}>
            원본 유지
          </button>
          <button className="primary" disabled={!!error} onClick={() => apply(action)}>
            B 테이크 적용
          </button>
        </div>
      </div>
    </Modal>
  )
}
