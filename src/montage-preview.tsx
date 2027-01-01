import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Pause, Play, Repeat2, SkipBack, SkipForward } from 'lucide-react'
import { fitAspect, tc, stop, clamp, type Clip, type Project } from './model.ts'
import { Monitor } from './playback.ts'
import { renders } from './render-queue.ts'
import { Icon, fill } from './ui.tsx'
import type { Bank } from './media.ts'

type Props = {
  p: Project
  bank: Bank
  cuts: Clip[]
  back: () => void
  apply: () => void
}

// A private transport reviews only the proposed part of the sequence. The
// active timeline keeps its playhead, undo stack and source monitor marks.
export function MontagePreview({ p, bank, cuts, back, apply }: Props) {
  const start = cuts[0].start,
    end = stop(cuts.at(-1)!)
  const [time, at] = useState(start)
  const [playing, run] = useState(true)
  const [loop, repeat] = useState(false)
  const [error, warn] = useState('')
  const player = useMemo(() => {
    const m = new Monitor()
    m.bank = bank
    return m
  }, [bank])
  const canvas = useRef<HTMLCanvasElement>(null)
  const [w, h] = fitAspect(p.ratio, 720)
  const head = clamp(time, start, end - 1)
  const current = cuts.findLastIndex((c) => c.start <= head)
  const source = p.assets.find((a) => a.id === cuts[current].asset)
  const cursor = useRef(start)
  function seek(f: number) {
    run(false)
    cursor.current = clamp(f, start, end - 1)
    at(cursor.current)
  }
  function toggle() {
    if (playing) run(false)
    else {
      if (cursor.current >= end) cursor.current = start
      warn('')
      run(true)
    }
  }
  useEffect(() => {
    player.canvas = canvas.current
    player.onTick = (f) => {
      cursor.current = f
      at(f)
    }
    player.onEnd = () => run(false)
    player.onError = (message) => {
      warn(message)
      run(false)
    }
    return () => {
      player.halt()
      player.onEnd = player.onTick = player.onError = () => {}
      player.canvas = null
      void player.audio?.close()
    }
  }, [player])
  useEffect(() => {
    if (!playing) {
      player.seek(p, clamp(cursor.current, start, end - 1))
      return
    }
    renders.preview(true)
    const seq = { live: true }
    const from = cursor.current >= end ? start : Math.max(start, cursor.current)
    void player.play(p, from, end, loop ? start : undefined).catch((e) => {
      if (seq.live) {
        warn(String(e))
        run(false)
      }
    })
    return () => {
      seq.live = false
      player.halt()
      renders.preview(false)
    }
  }, [player, p, playing, loop, start, end, playing ? 0 : head])
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (e.metaKey || e.altKey || e.ctrlKey) return
      if (e.code === 'Space' || e.code === 'KeyK') {
        if (e.target instanceof HTMLButtonElement && e.code === 'Space') return
        if (!e.repeat) {
          if (e.code === 'Space') toggle()
          else run(false)
        }
      } else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        seek(cursor.current + (e.code === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1))
      } else if (e.code === 'Home') seek(start)
      else if (e.code === 'End') seek(end - 1)
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', handle, true)
    return () => window.removeEventListener('keydown', handle, true)
  }, [playing, start, end])
  return (
    <div className="montage-review">
      <div className="montage-now">
        <b>
          {current + 1} / {cuts.length}
        </b>
        <span>{source?.name}</span>
        <strong>
          {tc(head)} / {tc(end)}
        </strong>
      </div>
      <canvas
        ref={canvas}
        width={w}
        height={h}
        aria-label="자동 배치 미리보기"
        tabIndex={0}
        onClick={toggle}
      />
      <div className="montage-rail">
        <input
          type="range"
          aria-label="배치 미리보기 위치"
          min={start}
          max={end - 1}
          step={1}
          value={head}
          style={fill(((head - start) * 100) / Math.max(1, end - 1 - start))}
          onChange={(e) => seek(+e.target.value)}
        />
        <div aria-hidden="true">
          {cuts.map((c, i) => (
            <span key={c.id} style={{ flex: c.len }} data-current={current === i} />
          ))}
        </div>
      </div>
      <div className="montage-controls">
        <Icon
          icon={SkipBack}
          label="배치 이전 컷"
          disabled={head === start}
          onClick={() =>
            seek(head > cuts[current].start ? cuts[current].start : cuts[Math.max(0, current - 1)].start)
          }
        />
        <Icon
          icon={ChevronLeft}
          label="배치 이전 프레임"
          disabled={head === start}
          onClick={() => seek(head - 1)}
        />
        <Icon
          icon={playing ? Pause : Play}
          label={playing ? '배치 일시 정지' : '배치 재생'}
          onClick={toggle}
        />
        <Icon
          icon={ChevronRight}
          label="배치 다음 프레임"
          disabled={head === end - 1}
          onClick={() => seek(head + 1)}
        />
        <Icon
          icon={SkipForward}
          label="배치 다음 컷"
          disabled={!cuts[current + 1]}
          onClick={() => seek(cuts[current + 1].start)}
        />
        <Icon icon={Repeat2} label="배치 반복 재생" active={loop} onClick={() => repeat(!loop)} />
      </div>
      {error && (
        <p className="montage-warning" role="alert">
          {error}
        </p>
      )}
      <div className="montage-footer">
        <span>
          {bank.bypassColor ? '미리보기에서 색 보정이 꺼져 있습니다.' : '확정하면 타임라인에 적용됩니다.'}
        </span>
        <button className="secondary" onClick={back}>
          목록으로
        </button>
        <button className="primary" onClick={apply}>
          {cuts.length}컷 배치
        </button>
      </div>
    </div>
  )
}
