import { useSyncExternalStore, useState, useEffect, useMemo, useRef, type RefObject } from 'react'
import {
  outputRates,
  outputTiming,
  editTicks,
  displayDuration,
  videoTicks,
  isBitrateMbps,
  minMbps,
  maxMbps,
} from './output-rates.ts'
import { Download, ListPlus } from 'lucide-react'
import { createRenderer, renders, type RenderInput } from './render-queue.ts'
import { Modal } from './ui.tsx'
import type { Receipt } from './delivery-review.tsx'
import type { Transport } from './commands.ts'
import { type Range, type Project, tc, fitAspect, duration } from './model.ts'
import { type Sources } from './media.ts'
import { mediaIds } from './sequences.ts'
import { layout } from './tracks.ts'
import { type Format, formats } from './delivery.ts'
import { download } from './archive.ts'
import {
  editions,
  checkBundleSize,
  videoSize,
  videoBitrate,
  type FrameRate,
  type Edition,
} from './delivery-settings.ts'
import './export-ui.css'

type Props = {
  project: Project
  revision: number
  head: number
  sources: Sources
  region?: Range
  initial?: Extract<Transport, { type: 'prepare_export' }>
  size: number
  setSize: (n: number) => void
  meter: RefObject<number | undefined>
  queued: (id: number) => void
  done: (label: string, receipt?: Receipt) => void
  close: () => void
}

export function ExportDialog({
  project,
  revision,
  head,
  region,
  initial,
  size,
  setSize,
  meter,
  queued,
  done,
  close,
  sources,
}: Props) {
  const rendering = useSyncExternalStore(renders.subscribe, () =>
    renders.get().jobs.some((j) => j.status === 'rendering'),
  )
  const [regionOnly, setRegionOnly] = useState(!!initial?.useRange)
  const [format, setFormat] = useState<Format>(initial?.format ?? 'mp4')
  const [rate, setRate] = useState<FrameRate>(initial?.fps ?? 30)
  const fps = format === 'mp4' ? rate : 30
  const [quality, setQuality] = useState(initial?.bitrateMbps === undefined ? 'auto' : 'custom')
  const [custom, setCustom] = useState(String(initial?.bitrateMbps ?? ''))
  const standard = videoBitrate(size, fps) / 1e6
  const profiles = [
    { id: 'compact', title: '용량 절약', value: standard / 2 },
    { id: 'auto', title: '표준', value: standard },
    { id: 'high', title: '고화질', value: standard * 1.5 },
  ]
  const bitrateMbps =
    format !== 'mp4' || quality === 'auto'
      ? undefined
      : quality === 'custom'
        ? Number(custom)
        : profiles.find((p) => p.id === quality)?.value
  const invalid = bitrateMbps !== undefined && !isBitrateMbps(bitrateMbps)
  const [review, setReview] = useState(!!initial?.checkAudio)
  const [progress, update] = useState<number>()
  const [lane, setLane] = useState<Edition>()
  const [toast, setToast] = useState('')
  const [choices, setChoices] = useState<Edition[] | 'all' | undefined>(initial?.editions)
  const worker = useRef<Worker | null>(null)
  const total = duration(project)
  const frame = Math.max(0, Math.min(head, total - 1))
  const span = format === 'png' ? { a: frame, b: frame + 1 } : regionOnly ? region : undefined
  const a = span?.a ?? 0,
    b = span?.b ?? total
  const available = useMemo(() => editions(project, { a, b }), [project, a, b])
  const batch = format === 'mp4' && choices !== undefined
  const checkAudio = !batch && review && format !== 'png'
  const selected = batch
    ? choices === 'all'
      ? available
      : choices.filter((id) => id === 'clean' || available.includes(id))
    : []
  const extension = batch ? 'zip' : format
  const mime = batch ? 'application/zip' : formats[format]
  const exportName =
    project.title +
    (span ? '_' + span.a + (format === 'png' ? '' : '-' + span.b) : '') +
    (fps !== 30 ? '_' + fps + 'fps' : '') +
    (bitrateMbps && !invalid ? '_' + bitrateMbps + 'Mbps' : '') +
    (batch ? '_자막별' : '') +
    '.' +
    extension
  const exportFrames = b - a
  const timing = outputTiming(fps, exportFrames)
  const videoLength = timing.count * timing.ticks
  const rounded = videoLength !== exportFrames * editTicks
  const estimate = invalid ? 0 : videoSize(exportFrames, size, fps, bitrateMbps)
  const empty = batch && !selected.length
  function message(e: unknown) {
    setToast(e instanceof Error ? e.message : String(e))
  }
  function setProgress(value?: number) {
    meter.current = value
    update(value)
  }
  useEffect(
    () => () => {
      worker.current?.terminate()
      worker.current = null
      meter.current = undefined
    },
    [meter],
  )
  function allowed(direct: boolean) {
    if (invalid) return false
    setToast('')
    if (batch) {
      try {
        checkBundleSize(estimate, selected.length, direct)
      } catch (e) {
        message(e)
        return false
      }
    }
    return !empty
  }
  function toggle(id: Edition) {
    setChoices(selected.includes(id) ? selected.filter((c) => c !== id) : [...selected, id])
  }
  function cancel() {
    worker.current?.terminate()
    worker.current = null
    setProgress(undefined)
    setLane(undefined)
  }
  function snapshot(): RenderInput {
    const registry = { sequences: new Set<string>(), cameras: new Set<string>() }
    const ids = mediaIds(project, project.clips, registry)
    // The timeline and its nested sequences are immutable. Keep references to used originals
    // while leaving the media bin's thumbnail strips, waveforms and notes out of each worker.
    const assets = project.assets
      .filter((asset) => ids.has(asset.id) || registry.cameras.has(asset.id))
      .map((asset) => ({ ...asset, poster: '', strip: '', peaks: undefined }))
    const files = Object.fromEntries(Object.entries(sources).filter(([key]) => ids.has(key)))
    const sequences = project.sequences
      ?.filter((s) => registry.sequences.has(s.id))
      .map((s) => ({ ...s, notes: undefined }))
    const p = { ...project, sequences, assets, focus: undefined, notes: undefined }
    return {
      p,
      files,
      size,
      fps,
      bitrateMbps,
      span: { a, b },
      format,
      checkAudio,
      editions: batch ? selected : undefined,
    }
  }
  function enqueue() {
    if (worker.current || !total || !allowed(false)) return
    const [width, height] = fitAspect(project.ratio, size)
    try {
      const id = renders.add(snapshot(), {
        revision,
        mime,
        name: exportName,
        summary: [
          format === 'wav' ? 'PCM 24비트 · 48 kHz' : width + ' × ' + height,
          ...(format === 'mp4' ? [fps + ' fps', (bitrateMbps ?? standard) + ' Mbps'] : []),
          ...(batch ? [selected.map((v) => (v === 'clean' ? '무자막' : v)).join(' · ')] : []),
          format === 'png' ? tc(frame) : span ? tc(a) + ' – ' + tc(b) : '전체 ' + tc(b),
        ].join(' · '),
        estimate:
          format === 'wav'
            ? 44 + exportFrames * 9600
            : format === 'png'
              ? width * height * 4 + 65536
              : estimate * (batch ? selected.length : 1),
      })
      queued(id)
    } catch (e) {
      message(e)
    }
  }
  async function saveToDisk() {
    try {
      if (!allowed(true)) return
      const picker = (
        window as Window & {
          showSaveFilePicker?: (o: {
            suggestedName: string
            types: unknown[]
          }) => Promise<FileSystemFileHandle>
        }
      ).showSaveFilePicker
      if (!picker) return
      const handle = await picker({
        suggestedName: exportName,
        types: [{ description: extension.toUpperCase(), accept: { [mime]: ['.' + extension] } }],
      })
      render(handle)
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) message(e)
    }
  }
  function render(handle?: FileSystemFileHandle) {
    if (worker.current || !total || !allowed(!!handle)) return
    setProgress(0)
    let w: Worker
    try {
      w = createRenderer()
    } catch (e) {
      message(e)
      cancel()
      return
    }
    worker.current = w
    w.onerror = (e) => {
      if (worker.current !== w) return
      message(e.message || '출력 도구를 열 수 없습니다. 연결을 확인하세요.')
      cancel()
    }
    w.onmessage = ({ data }) => {
      if (worker.current !== w) return
      if (data.error) {
        message(data.error)
        cancel()
        return
      }
      if (data.file || data.buffer || data.saved) {
        const file: Blob | undefined =
          data.file ?? (data.buffer ? new Blob([data.buffer], { type: mime }) : undefined)
        if (file) download(file, exportName)
        cancel()
        const source = file ?? handle
        if (checkAudio && source) {
          done(extension.toUpperCase(), {
            source,
            projectId: project.id,
            revision,
            name: handle?.name ?? exportName,
            before: data.before,
            format,
            start: span?.a ?? 0,
            frames: exportFrames,
          })
        } else done(extension.toUpperCase())
      } else {
        setLane(data.lane)
        setProgress(data.progress)
      }
    }
    try {
      w.postMessage({ ...snapshot(), handle })
    } catch (e) {
      message(e)
      cancel()
    }
  }
  return (
    <Modal
      title="영상 내보내기"
      close={() => {
        if (worker.current) cancel()
        close()
      }}
    >
      <div className="method output-formats">
        {(['mp4', 'wav', 'png'] as const).map((v, i) => (
          <button
            key={v}
            className={format === v ? 'current' : ''}
            aria-pressed={format === v}
            disabled={progress !== undefined}
            onClick={() => {
              setFormat(v)
              setToast('')
            }}
          >
            {['MP4 영상', 'WAV 오디오', 'PNG 현재 프레임'][i]}
          </button>
        ))}
      </div>
      <div className="export-body">
        <p className="output-name">{exportName}</p>
        <div className="export-options">
          {format !== 'png' && region && (
            <label>
              범위
              <select
                aria-label="내보내기 범위"
                value={regionOnly ? 'region' : 'all'}
                disabled={progress !== undefined}
                onChange={(e) => setRegionOnly(e.target.value === 'region')}
              >
                <option value="all">전체 시퀀스</option>
                <option value="region">I/O 선택 구간</option>
              </select>
            </label>
          )}
          {format !== 'wav' && (
            <label>
              해상도
              <select
                aria-label="해상도"
                value={size}
                disabled={progress !== undefined}
                onChange={(e) => setSize(+e.target.value)}
              >
                {[2160, 1080, 720].map((n) => (
                  <option key={n} value={n}>
                    {fitAspect(project.ratio, n).join(' × ')}
                  </option>
                ))}
              </select>
            </label>
          )}
          {format === 'mp4' && (
            <label>
              프레임 속도
              <select
                aria-label="출력 프레임 속도"
                value={rate}
                disabled={progress !== undefined}
                onChange={(e) => {
                  setRate(Number(e.target.value) as FrameRate)
                  setToast('')
                }}
              >
                {outputRates.map((n) => (
                  <option key={n} value={n}>
                    {n} fps{n === 30 ? ' · 기본' : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
          {format === 'mp4' && (
            <>
              <label>
                H.264 품질
                <select
                  aria-label="H.264 품질"
                  value={quality}
                  disabled={progress !== undefined}
                  onChange={(e) => {
                    if (e.target.value === 'custom' && !custom) setCustom(String(bitrateMbps ?? standard))
                    setQuality(e.target.value)
                    setToast('')
                  }}
                >
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title} · {p.value} Mbps
                    </option>
                  ))}
                  <option value="custom">직접 지정</option>
                </select>
              </label>
              {quality === 'custom' && (
                <label className="custom-bitrate">
                  목표 비트레이트
                  <span>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={minMbps}
                      max={maxMbps}
                      step="0.1"
                      aria-label="영상 목표 비트레이트"
                      value={custom}
                      aria-invalid={invalid}
                      aria-describedby="bitrate-hint"
                      disabled={progress !== undefined}
                      onChange={(e) => {
                        setCustom(e.target.value)
                        setToast('')
                      }}
                    />
                    Mbps
                  </span>
                </label>
              )}
            </>
          )}
          {format === 'mp4' && (available.length > 0 || batch) && (
            <label>
              자막
              <select
                aria-label="영상의 자막"
                value={batch ? 'batch' : 'screen'}
                disabled={progress !== undefined}
                onChange={(e) => {
                  setChoices(e.target.value === 'batch' ? 'all' : undefined)
                  setToast('')
                }}
              >
                <option value="screen">화면에 보이는 대로</option>
                <option value="batch">언어별 일괄 출력 · ZIP</option>
              </select>
            </label>
          )}
          {format === 'png' ? (
            <div>
              현재 프레임<span>{tc(frame)}</span>
            </div>
          ) : (
            <div>
              {rounded ? '영상 길이' : '재생 시간'}
              <span>
                {displayDuration(videoLength)}
                {format === 'mp4' ? ' · ' + timing.count.toLocaleString('ko-KR') + '프레임' : ''}
              </span>
            </div>
          )}
          {format === 'wav' ? (
            <>
              <div>
                오디오<span>PCM 24비트 · 48kHz 스테레오</span>
              </div>
              <div>
                예상 용량<span>{((44 + exportFrames * 9600) / 1e6).toFixed(2)} MB</span>
              </div>
            </>
          ) : (
            format === 'mp4' && (
              <>
                <div>
                  예상 용량
                  <span>
                    {invalid
                      ? '—'
                      : '약 ' +
                        (empty ? 0 : Math.max(0.1, (estimate * (batch ? selected.length : 1)) / 1e6)).toFixed(
                          1,
                        ) +
                        ' MB'}
                  </span>
                </div>
              </>
            )
          )}
        </div>
        <div className="export-details">
          {quality === 'custom' && format === 'mp4' && (
            <p id="bitrate-hint" className="frame-rate-note" role={invalid ? 'alert' : undefined}>
              {invalid
                ? '0.5~120 Mbps 범위에서 소수 첫째 자리까지 입력하세요.'
                : '장면과 인코더에 따라 실제 파일 크기는 달라질 수 있습니다.'}
            </p>
          )}
          {fps !== 30 && (
            <p className="frame-rate-note">
              {rounded
                ? '편집 구간 ' +
                  displayDuration(exportFrames * editTicks) +
                  ' · 마지막 화면을 ' +
                  (((videoLength - exportFrames * editTicks) * 1000) / videoTicks).toFixed(1) +
                  'ms 더 표시합니다. '
                : '편집은 30 fps 기준입니다. '}
              원본과 출력 속도에 따라 화면을 건너뛰거나 반복할 수 있습니다.
            </p>
          )}
          {batch && (
            <fieldset className="edition-list" disabled={progress !== undefined}>
              <legend>선택한 언어마다 MP4 · SRT · VTT</legend>
              {available.map((id) => (
                <label key={id}>
                  <input
                    type="checkbox"
                    aria-label={id + ' 출력'}
                    checked={selected.includes(id)}
                    onChange={() => toggle(id)}
                  />
                  <span>{id}</span>
                  <b>{layout(project).names[id] || '자막'}</b>
                  {!!project.muted[id] && <small>현재 숨김</small>}
                </label>
              ))}
              <label>
                <input
                  type="checkbox"
                  checked={selected.includes('clean')}
                  onChange={() => toggle('clean')}
                />
                현재 자막 제외 · MP4
              </label>
              <p>
                {empty
                  ? '저장할 버전을 선택하세요.'
                  : '현재 시퀀스의 자막만 바꿉니다. 중첩된 제목은 유지됩니다.'}
              </p>
            </fieldset>
          )}
          {!batch && format !== 'png' && (
            <label className="check-export">
              <input
                type="checkbox"
                checked={checkAudio}
                disabled={progress !== undefined}
                onChange={(e) => setReview(e.target.checked)}
              />
              <span>출력 후 음량 검수</span>
              <small>LUFS · 트루 피크</small>
            </label>
          )}
          {format !== 'png' && ((format === 'mp4' && size === 2160) || exportFrames > 30 * 300) && (
            <p className="export-hint">
              긴 영상은 디스크에 바로 쓰면 메모리를 아낄 수 있습니다. 4K 지원 여부는 기기의 인코더에 따라
              달라집니다.
            </p>
          )}
        </div>
      </div>
      <div className="save-actions">
        {progress === undefined ? (
          <>
            {rendering && (
              <p className="frame-rate-note">
                렌더링 중입니다. 새 작업을 대기열에 추가하거나 현재 출력이 끝난 뒤 저장하세요.
              </p>
            )}
            <div className="export-buttons">
              <button
                className="primary wide"
                disabled={rendering || empty || invalid}
                onClick={() => render()}
              >
                <Download />
                {batch ? 'ZIP으로 저장 · 영상 ' + selected.length + '개' : format.toUpperCase() + '로 저장'}
              </button>
              <button
                className="secondary wide"
                disabled={empty || invalid}
                onClick={enqueue}
                title="현재 편집을 고정해 순서대로 출력합니다. 이 탭을 닫기 전에 결과를 저장하세요."
              >
                <ListPlus />
                대기열에 추가
              </button>
            </div>
            {'showSaveFilePicker' in window && (
              <button
                className="secondary wide direct-save"
                disabled={rendering || empty || invalid}
                onClick={saveToDisk}
              >
                폴더 지정 · 디스크에 바로 쓰기
              </button>
            )}
          </>
        ) : (
          <>
            {batch && lane && (
              <p className="edition-status">
                {selected.indexOf(lane) + 1} / {selected.length}　
                {lane === 'clean' ? '현재 자막 제외' : lane + ' ' + (layout(project).names[lane] ?? '')}
              </p>
            )}
            <progress aria-label="내보내기 진행률" max={1} value={progress} />
            <button className="secondary wide" onClick={cancel}>
              내보내기 취소 · {Math.round(progress * 100)}%
            </button>
          </>
        )}
        {toast && <p role="alert">{toast}</p>}
      </div>
    </Modal>
  )
}
