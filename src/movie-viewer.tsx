import { useLayoutEffect, useState, useRef } from 'react'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  Maximize,
  Minimize,
  Pause,
  Play,
  Repeat2,
  ScanLine,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { clamp, tc } from './model.ts'
import { Icon, Modal, fill } from './ui.tsx'
import { editPosition, movieIndex, movieSeek, type MovieClock } from './movie-proof.ts'
import { displayDuration } from './output-rates.ts'
import './movie-viewer.css'

type Props = {
  file: Blob
  name: string
  summary: string
  movie: MovieClock
  frame: number
  jump?: (f: number) => void
  save: () => void
  back: () => void
  close: () => void
}

export function MovieViewer({ file, name, summary, movie, frame, jump, save, back, close }: Props) {
  const ref = useRef<HTMLVideoElement>(null)
  const screen = useRef<HTMLDivElement>(null)
  const cursor = useRef(frame - 1)
  const [index, setIndex] = useState(frame - 1)
  const [playing, play] = useState(false)
  const [ready, loaded] = useState(false)
  const [muted, mute] = useState(false)
  const [loop, repeat] = useState(false)
  const [error, fail] = useState('')
  const [large, expand] = useState(false)
  const go = (i: number) => {
    cursor.current = i
    setIndex(i)
  }
  const end = movie.count - 1
  const seek = (i: number) => {
    const v = ref.current!
    if (!ready) return
    v.pause()
    go(clamp(i, 0, end))
    v.currentTime = movieSeek(movie, cursor.current)
  }
  const toggle = () => {
    const v = ref.current!
    if (!ready) return
    if (!v.paused) return v.pause()
    if (v.ended) seek(0)
    v.play().catch((e) => {
      if (e.name !== 'AbortError') fail('재생을 시작할 수 없습니다. 저장한 뒤 기기에서 확인하세요.')
    })
  }
  const full = () => {
    const request =
      document.fullscreenElement === screen.current
        ? document.exitFullscreen()
        : screen.current!.requestFullscreen()
    request.catch(() => fail('이 창에서 전체 화면을 열 수 없습니다.'))
  }
  useLayoutEffect(() => {
    const v = ref.current!
    const url = URL.createObjectURL(file)
    v.src = url
    const changed = () => expand(document.fullscreenElement === screen.current)
    document.addEventListener('fullscreenchange', changed)
    let ticket: number | undefined
    const tick: VideoFrameRequestCallback = (_, meta) => {
      if (!v.paused && !v.seeking) go(movieIndex(movie, meta.mediaTime))
      ticket = v.requestVideoFrameCallback(tick)
    }
    if ('requestVideoFrameCallback' in v) ticket = v.requestVideoFrameCallback(tick)
    return () => {
      document.removeEventListener('fullscreenchange', changed)
      if (ticket !== undefined) v.cancelVideoFrameCallback(ticket)
      v.pause()
      v.removeAttribute('src')
      v.load()
      URL.revokeObjectURL(url)
    }
  }, [file, movie])
  useLayoutEffect(() => {
    function press(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.target instanceof HTMLSelectElement) return
      const step = e.shiftKey ? 5 : 1
      const actions: Record<string, () => void> = {
        Space: toggle,
        Home: () => seek(0),
        End: () => seek(end),
        ArrowLeft: () => seek(cursor.current - step),
        ArrowRight: () => seek(cursor.current + step),
      }
      if (!Object.hasOwn(actions, e.code)) return
      e.preventDefault()
      if (e.code !== 'Space' || !e.repeat) actions[e.code]()
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  })
  const edit = editPosition(movie, index)
  return (
    <Modal title="출력 결과 확인" close={close}>
      <div className="proof-view">
        <div className="proof-title">
          <strong title={name}>{name}</strong>
          <small>{summary}</small>
        </div>
        <div className="proof-screen" ref={screen}>
          <video
            ref={ref}
            playsInline
            loop={loop}
            muted={muted}
            aria-label="완성된 MP4"
            preload="auto"
            onClick={toggle}
            onLoadedMetadata={(e) => {
              if (frame > 1) e.currentTarget.currentTime = movieSeek(movie, frame - 1)
            }}
            onLoadedData={() => loaded(true)}
            onError={() => {
              loaded(false)
              fail('이 브라우저에서 영상을 열 수 없습니다. 저장한 뒤 기기에서 확인하세요.')
            }}
            onPlay={() => play(true)}
            onPause={() => play(false)}
            onEnded={() => go(end)}
            onTimeUpdate={(e) => {
              const v = e.currentTarget
              if (!('requestVideoFrameCallback' in HTMLVideoElement.prototype) && !v.paused && !v.seeking)
                go(movieIndex(movie, v.currentTime))
            }}
          />
          <div className="proof-strip">
            <div className="proof-readout">
              <strong>{displayDuration(index * movie.ticks)}</strong>
              <span>
                <b>{index + 1}</b> / {movie.count}장
              </span>
              <span>편집 {tc(edit)}</span>
            </div>
            <input
              type="range"
              min={1}
              max={movie.count}
              step={1}
              value={index + 1}
              onChange={(e) => seek(e.currentTarget.valueAsNumber - 1)}
              disabled={!ready}
              aria-label="출력 결과 위치"
              style={fill(end > 0 ? (index / end) * 100 : 100)}
            />
            <div className="proof-controls">
              <Icon
                icon={ChevronLeft}
                label="결과 이전 프레임"
                disabled={!ready || index === 0}
                onClick={() => seek(cursor.current - 1)}
              />
              <Icon
                icon={playing ? Pause : Play}
                label={playing ? '출력 일시 정지' : '출력 재생'}
                onClick={toggle}
                className="proof-play"
                disabled={!ready}
              />
              <Icon
                icon={ChevronRight}
                label="결과 다음 프레임"
                disabled={!ready || index === end}
                onClick={() => seek(cursor.current + 1)}
              />
              <Icon icon={Repeat2} label="출력 반복" active={loop} onClick={() => repeat(!loop)} />
              <select
                aria-label="출력 재생 속도"
                defaultValue="1"
                onChange={(e) => {
                  ref.current!.playbackRate = Number(e.target.value)
                }}
              >
                {[0.25, 0.5, 1, 1.5, 2].map((x) => (
                  <option key={x} value={x}>
                    {x}×
                  </option>
                ))}
              </select>
              <Icon
                icon={muted ? VolumeX : Volume2}
                label="출력 음소거"
                active={muted}
                onClick={() => mute(!muted)}
              />
              {document.fullscreenEnabled && (
                <Icon
                  icon={large ? Minimize : Maximize}
                  label={large ? '전체 화면 닫기' : '출력 전체 화면'}
                  onClick={full}
                />
              )}
            </div>
            {error && <p role="alert">{error}</p>}
          </div>
        </div>
        <p className="proof-help">
          {jump
            ? 'Space 재생 · ← → 한 장 · Shift 함께 다섯 장 · Home / End 처음과 끝'
            : '대기열에 추가한 편집본이 열려 있을 때만 해당 위치로 이동할 수 있습니다.'}
        </p>
        <div className="proof-actions">
          <button className="secondary" onClick={back}>
            <ArrowLeft size={15} />
            대기열
          </button>
          <button
            className="secondary"
            onClick={() => jump?.(editPosition(movie, cursor.current))}
            disabled={!jump || !ready}
          >
            <ScanLine size={15} />
            여기서 편집
          </button>
          <button className="primary" onClick={save}>
            <Download size={15} />
            MP4 저장
          </button>
        </div>
      </div>
    </Modal>
  )
}
