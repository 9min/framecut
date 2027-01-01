import { useState, useEffect, useMemo } from 'react'
import { Play, Pause, ScanLine } from 'lucide-react'
import type { Project } from './model.ts'
import { tc, duration } from './model.ts'
import { verticalVersion, openings } from './vertical.ts'
import { Monitor } from './playback.ts'
import { Icon, Modal, fill } from './ui.tsx'
import type { Bank } from './media.ts'
export function Versions({
  p,
  bank,
  close,
  save,
}: {
  p: Project
  bank: Bank
  close: () => void
  save: (project: Project) => void
}) {
  const { len, list } = useMemo(() => openings(p), [p])
  const [index, setIndex] = useState(0)
  const [playing, play] = useState(false)
  const [time, seek] = useState(0),
    [error, warn] = useState('')
  const [safe, setSafe] = useState(true)
  const [cues, update] = useState(list.map((x) => x.offset))
  const monitor = useMemo(() => {
    const m = new Monitor()
    m.bank = bank
    return m
  }, [bank])
  const preview = useMemo(() => verticalVersion(p, index, cues[index]), [p, index, cues])
  const last = Math.min(len + 30, duration(p))
  monitor.onTick = seek
  monitor.onError = (e) => {
    warn(e)
    play(false)
    monitor.onEnd = () => {}
  }
  monitor.onEnd = () => {
    if (playing && !error) {
      seek(0)
      void monitor.play(preview, 0, last)
    }
  }
  useEffect(() => {
    if (playing) void monitor.play(preview, time >= last ? 0 : time, last)
    else monitor.seek(preview, Math.min(time, last - 1))
    return () => monitor.halt()
  }, [preview, monitor, playing, playing ? 0 : time])
  useEffect(
    () => () => {
      void monitor.audio?.close()
    },
    [monitor],
  )
  const available = list[index].asset.frames - len
  return (
    <Modal title="세로 버전 비교" close={close}>
      <div className="versions">
        <div className="portrait">
          <canvas
            aria-label="세로 영상 비교"
            width={360}
            height={640}
            ref={(node) => {
              monitor.canvas = node
            }}
          />
          {safe && <div className="safe-area" />}
        </div>
        <div className="variants">
          <h3>도입부 {+(len / 30).toFixed(2)}초 · 9:16</h3>
          <p>V1은 화면 중앙에 맞춰 자릅니다. 원본 소리와 다른 트랙은 유지됩니다.</p>
          {list.map(({ asset }, i) => (
            <button
              key={i}
              className={'choice ' + (index === i ? 'picked' : '')}
              aria-pressed={index === i}
              aria-label={'도입부 ' + String.fromCharCode(65 + i)}
              onClick={() => {
                setIndex(i)
                warn('')
              }}
            >
              <img src={asset.poster} alt="" />
              <div>
                <b>
                  {String.fromCharCode(65 + i)} · {i ? asset.name : '현재 도입부'}
                </b>
                <time>{tc(cues[i])}</time>
              </div>
            </button>
          ))}
          {index > 0 && available > 0 && (
            <label>
              후보 시작점
              <input
                aria-label="세로 후보 시작점"
                type="range"
                value={cues[index]}
                min={0}
                max={available}
                style={fill((100 * cues[index]) / available)}
                onChange={(e) => {
                  play(false)
                  update(cues.map((v, i) => (i === index ? +e.target.value : v)))
                }}
              />
            </label>
          )}
          <p>선택한 버전을 별도 프로젝트로 저장합니다. 자막과 피사체 위치를 확인하세요.</p>
          {error && <p className="warning">{error}</p>}
        </div>
      </div>
      <div className="versions-control">
        <Icon
          label={playing ? '도입부 정지' : '도입부 반복 재생'}
          icon={playing ? Pause : Play}
          onClick={() => play(!playing)}
        />
        <input
          type="range"
          aria-label="세로 비교 위치"
          min={0}
          max={last - 1}
          value={time}
          style={fill((time * 100) / (last - 1 || 1))}
          onChange={(e) => {
            play(false)
            seek(+e.target.value)
          }}
        />
        <time>{tc(time)}</time>
        <Icon label="안전 영역 표시" active={safe} icon={ScanLine} onClick={() => setSafe(!safe)} />
      </div>
      <div className="place">
        <button className="secondary" onClick={close}>
          취소
        </button>
        <button className="primary" disabled={!!error} onClick={() => save(preview)}>
          선택한 버전 저장
        </button>
      </div>
    </Modal>
  )
}
