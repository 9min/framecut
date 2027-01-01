import { useEffect, useMemo, useState } from 'react'
import { AudioLines, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react'
import { Modal, Icon, NumberBox } from './ui.tsx'
import { alignSources } from './analyze.ts'
import type { Alignment, Trace } from './sync-audio.ts'
import { recordingPair, recordingPlacement, type RecordingEdit } from './recording.ts'
import { at, tc, type Project } from './model.ts'
import type { Sources } from './media.ts'
import './recording.css'

function Envelope({ trace, delta }: { trace: Trace; delta: number }) {
  const width = 520
  function points(bins: Float32Array, offset: number, y: number) {
    const top = bins.reduce((mx, v) => Math.max(mx, v), 0.001)
    const path: string[] = []
    for (let x = 0; x < width; x++) {
      const lo = Math.floor((x * trace.a.length) / width) + offset
      if (lo < 0 || lo >= bins.length) continue
      const hi = Math.min(bins.length, Math.ceil(((x + 1) * trace.a.length) / width) + offset)
      let peak = 0
      for (let i = lo; i < hi; i++) peak = Math.max(peak, bins[i])
      const h = Math.max(0.6, (peak * 24) / top)
      path.push('M' + x + ' ' + (y - h) + 'v' + 2 * h)
    }
    return path.join('')
  }
  return (
    <svg aria-label="두 원본의 음량 변화 비교" viewBox="0 0 520 120" role="img">
      <path d={points(trace.a, 0, 30)} stroke="#71dabb" />
      <path d={points(trace.b, (delta - trace.base) * trace.parts, 90)} stroke="#8db8fa" />
      <path d="M0 60H520" stroke="#32353b" />
    </svg>
  )
}

export function RecordingDialog({
  p,
  ids,
  files,
  head,
  act,
  close,
}: {
  p: Project
  ids: string[]
  files: Sources
  head: number
  act: (a: RecordingEdit) => boolean
  close: () => void
}) {
  const pair = useMemo(
    () =>
      recordingPair(
        p,
        p.clips.filter((x) => ids.includes(x.id)),
      ),
    [p, ids],
  )
  const [delta, setDelta] = useState(pair?.guess ?? 0)
  const [alignment, setResult] = useState<Alignment>()
  const [error, setError] = useState('')
  const [progress, setProgress] = useState(0)
  const [fit, setFit] = useState(false)
  const [mute, setMute] = useState(false)
  const [link, setLink] = useState(false)
  useEffect(() => {
    if (!pair) return
    const job = new AbortController()
    const { video, audio, guess } = pair
    const start = video.offset
    void Promise.resolve()
      .then(() =>
        alignSources(
          p,
          files,
          video.asset,
          audio.asset,
          guess,
          { a: start, b: start + video.len },
          start + (at(video, head) ? head - video.start : 0),
          job.signal,
          setProgress,
          true,
        ),
      )
      .then((result) => {
        if (!job.signal.aborted) {
          setResult(result)
          setDelta(result.delta)
        }
      })
      .catch((e) => {
        if (!job.signal.aborted) setError(e.message)
      })
    return () => job.abort()
  }, [p, pair, head, files])
  if (!pair)
    return (
      <Modal title="외부 녹음 정렬" close={close}>
        <p className="warning">영상과 다른 원본의 녹음 한 개를 선택하세요.</p>
      </Modal>
    )
  const { video, audio } = pair
  const op: RecordingEdit = { type: 'syncRecording', id: video.id, audioId: audio.id, delta, fit, link }
  let proposed: ReturnType<typeof recordingPlacement> | undefined,
    issue = ''
  try {
    proposed = recordingPlacement(p, op)
  } catch (e) {
    issue = (e as Error).message
  }
  const name = (id: string) => p.assets.find((x) => x.id === id)?.name
  return (
    <Modal title="외부 녹음 정렬" close={close}>
      <div className="sync-record">
        <div className="record-tags">
          <span>
            {video.lane} · {name(video.asset)}
          </span>
          <span>
            {audio.lane} · {name(audio.asset)}
          </span>
        </div>
        {alignment?.trace && <Envelope trace={alignment.trace} delta={delta} />}
        {!alignment && !error && <p role="status">원본 소리 비교 중 · {Math.floor(progress * 100)}%</p>}
        {error && (
          <p className="warning" role="alert">
            {error}
          </p>
        )}
        {alignment && (
          <>
            <div className="record-controls">
              <AudioLines size={15} />
              <span>
                상관도 {alignment.score.toFixed(2)} · {(alignment.overlap / 30).toFixed(1)}초 비교
              </span>
              <Icon label="싱크 한 프레임 줄이기" icon={ChevronLeft} onClick={() => setDelta(delta - 1)} />
              <NumberBox
                label="녹음 싱크"
                prefix="싱크"
                value={delta}
                min={-2592000}
                max={2592000}
                unit="f"
                change={(v) => setDelta(Math.round(v))}
              />
              <Icon label="싱크 한 프레임 늘리기" icon={ChevronRight} onClick={() => setDelta(delta + 1)} />
              <Icon label="자동 정렬 값으로" icon={RotateCcw} onClick={() => setDelta(alignment.delta)} />
            </div>
            {proposed && (
              <div className="record-target">
                <b>
                  {tc(audio.start)} → {tc(proposed.start)}
                </b>
                <span>
                  {proposed.skip || proposed.tail
                    ? '앞 ' + proposed.skip + 'f · 뒤 ' + proposed.tail + 'f 줄임'
                    : '녹음 길이 유지'}
                </span>
              </div>
            )}
            <label>
              <input type="checkbox" checked={fit} onChange={(e) => setFit(e.target.checked)} />
              영상 구간에 맞춰 앞뒤 자르기
            </label>
            <label>
              <input
                type="checkbox"
                checked={!!proposed?.canMute && mute}
                disabled={!proposed?.canMute || video.muted}
                onChange={(e) => setMute(e.target.checked)}
              />
              카메라 소리 끄기{!proposed?.canMute && ' · 전체 구간을 덮는 녹음 필요'}
            </label>
            <label>
              <input
                type="checkbox"
                checked={!!video.group || link}
                disabled={!!video.group}
                onChange={(e) => setLink(e.target.checked)}
              />
              정렬한 두 클립을 그룹으로 연결
            </label>
            {issue && (
              <p className="warning" role="alert">
                {issue}
              </p>
            )}
          </>
        )}
        <footer>
          <button className="secondary" onClick={close}>
            취소
          </button>
          <button
            className="primary"
            disabled={!proposed || !alignment}
            onClick={() => {
              if (act({ ...op, muteCamera: !!proposed?.canMute && mute })) close()
            }}
          >
            정렬 적용
          </button>
        </footer>
      </div>
    </Modal>
  )
}
