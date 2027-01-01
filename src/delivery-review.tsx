import { useEffect, useRef, useState } from 'react'
import { LocateFixed } from 'lucide-react'
import { measureOutput } from './analyze.ts'
import { History } from './loudness-ui.tsx'
import { unit, type Reading } from './loudness.ts'
import { FPS, SR, tc } from './model.ts'
import { Modal, NumberBox } from './ui.tsx'
import type { OutputLevel } from './output-level.ts'
import './delivery-review.css'

export type Receipt = {
  projectId: string
  revision: number
  before?: Reading
  source: Blob | FileSystemFileHandle
  name: string
  format: 'mp4' | 'wav'
  start: number
  frames: number
}
export type Result = {
  format: Receipt['format']
  start: number
  frames: number
  samples: number
  before?: Pick<Reading, 'integrated' | 'truePeak'>
  hasAudio: boolean
  integrated: number | null
  truePeak: number | null
  peakFrame: number | null
}

export function DeliveryReview({
  receipt,
  close,
  record,
  seek,
}: {
  seek?: (frame: number) => void
  receipt: Receipt
  close: () => void
  record: (r: Result) => void
}) {
  const [progress, update] = useState(0)
  const [error, fail] = useState('')
  const [result, setResult] = useState<OutputLevel>()
  const [ceiling, setCeiling] = useState(-1)
  const [src, setSrc] = useState('')
  const player = useRef<HTMLAudioElement>(null)
  const callback = useRef(record)
  callback.current = record
  useEffect(() => {
    const job = new AbortController()
    let url = ''
    const { source, format, start, frames, before } = receipt
    async function run() {
      const file = source instanceof Blob ? source : await source.getFile()
      const output = await measureOutput(file, frames, job.signal, update)
      if (job.signal.aborted) return
      const { reading: r, samples } = output
      if (r) {
        url = URL.createObjectURL(file)
        setSrc(url)
      }
      setResult(output)
      callback.current({
        format,
        start,
        frames,
        samples,
        before: before ? { integrated: before.integrated, truePeak: before.truePeak } : undefined,
        hasAudio: !!r,
        integrated: r?.integrated ?? null,
        truePeak: r?.truePeak ?? null,
        peakFrame: r?.peakFrame ?? null,
      })
    }
    void run().catch((e) => {
      if (!job.signal.aborted) fail(e instanceof Error ? e.message : String(e))
    })
    return () => {
      job.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [receipt])
  const jump = (f: number) => {
    const el = player.current
    if (el) el.currentTime = Math.max(0, f / FPS + (result?.origin ?? 0))
  }
  const r = result?.reading
  const over = r?.truePeak != null && r.truePeak > ceiling
  const offset = r?.peakFrame == null ? null : r.peakFrame + Math.round((result?.origin ?? 0) * FPS)
  const peak = offset !== null && offset < receipt.frames ? receipt.start + offset : null
  return (
    <Modal title="출력 파일 음량 검수" close={close}>
      <div className="delivery-review">
        <div className="delivery-info">
          <strong>{receipt.name}</strong>
          <small>
            {receipt.format === 'wav' ? 'WAV · PCM 24비트' : 'MP4 · H.264'} · {tc(receipt.frames)}
          </small>
        </div>
        {error ? (
          <p role="alert">출력은 완료됐습니다. 검수 중 문제가 생겼습니다. {error}</p>
        ) : !result ? (
          <>
            <p role="status">출력 완료 · 파일의 오디오를 다시 읽고 있습니다.</p>
            <progress aria-label="출력 음량 분석 중" value={progress} max={1} />
          </>
        ) : !r ? (
          <p role="status">출력 파일에 오디오 트랙이 없습니다.</p>
        ) : (
          <>
            <div className="loud-values" aria-live="polite">
              <div>
                통합 음량
                <strong data-output="integrated">
                  {unit(r.integrated)} <small>LUFS</small>
                </strong>
              </div>
              <div>
                순간 최대
                <strong data-output="momentary">
                  {unit(r.momentary)} <small>LUFS</small>
                </strong>
              </div>
              <div>
                트루 피크
                <strong data-output="peak" className={over ? 'hot' : ''}>
                  {unit(r.truePeak)} <small>dBTP</small>
                </strong>
              </div>
            </div>
            {receipt.before && (
              <div className="before-output">
                <span>인코딩 전</span>
                <span data-output="before">
                  {unit(receipt.before.integrated)} LUFS · {unit(receipt.before.truePeak)} dBTP
                </span>
              </div>
            )}
            <div className="delivery-limit">
              <NumberBox
                label="출력 검수 피크 상한"
                prefix="상한"
                value={ceiling}
                min={-12}
                max={0}
                unit="dBTP"
                change={setCeiling}
              />
              <strong role="status" className={over ? 'hot' : ''}>
                {r.truePeak === null ? '무음' : over ? '피크 상한 초과' : '피크 상한 이내'}
              </strong>
            </div>
            {r.integrated !== null && <History r={r} seek={jump} />}
            <div className="loud-cue" data-samples={result.samples}>
              <small>
                {receipt.format === 'mp4' ? 'AAC' : 'PCM'} · 48kHz · {(result.samples / SR).toFixed(3)}초
              </small>
              {r.peakFrame !== null && (
                <button aria-label="출력 소리에서 피크로 이동" onClick={() => jump(r.peakFrame!)}>
                  <LocateFixed size={13} />
                  피크 {tc(r.peakFrame)}
                </button>
              )}
            </div>
            <audio ref={player} aria-label="출력 오디오" controls src={src} preload="metadata" />
            <p>
              {r.truePeak === null
                ? '들리는 소리가 없습니다. 믹서에서 음소거와 솔로 설정을 확인하세요.'
                : r.integrated === null
                  ? '0.4초 미만이거나 측정 기준보다 조용한 소리입니다.'
                  : over
                    ? '믹서의 마스터 게인을 낮춘 뒤 다시 내보내세요.'
                    : '그래프에서 원하는 위치를 눌러 출력한 소리를 확인하세요.'}
            </p>
          </>
        )}
        {peak !== null && seek && (
          <button
            className="primary wide"
            aria-label="타임라인 피크로 이동"
            onClick={() => {
              close()
              seek(peak)
            }}
          >
            <LocateFixed size={15} />
            타임라인 피크로 이동 · {tc(peak)}
          </button>
        )}
        <button className="secondary wide" onClick={close}>
          {!result && !error ? '검수 중단' : '편집기로 돌아가기'}
        </button>
      </div>
    </Modal>
  )
}
