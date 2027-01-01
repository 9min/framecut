import { samePictures, duration, FPS, type Project, type Range } from './model.ts'
import type { Sources } from './media.ts'
import { renderSources } from './render-sources.ts'
import { createRenderer } from './render-queue.ts'
import type { PreviewRate } from './playback.ts'
import { videoSize } from './delivery-settings.ts'

type Base = { a: number; b: number; fps: PreviewRate; size: number }
export type RangeReport = Base &
  (
    | { state: 'rendering'; progress: number; held: boolean }
    | { state: 'ready'; bytes: number }
    | { state: 'failed'; error: string }
  )
type Task = { source: Project; report: RangeReport; worker?: Worker; file?: Blob }
export type RenderedPictures = { file: Blob; span: Range; size: number; failed: () => void }
export const rangeBudget = 128 * 1024 * 1024
export function previewSettings(project: Project, span: Range | undefined, size: number, fps: PreviewRate) {
  if (
    !span ||
    !Number.isSafeInteger(span.a) ||
    !Number.isSafeInteger(span.b) ||
    span.a < 0 ||
    span.b > duration(project) ||
    span.b <= span.a
  )
    throw Error('I와 O로 미리 그릴 구간을 지정하세요.')
  if (![360, 540, 720, 1080].includes(size) || ![30, 60].includes(fps))
    throw Error('미리보기 설정을 확인하세요.')
  const length = span.b - span.a
  if (length > FPS * 120) throw Error('미리 그릴 구간은 2분까지입니다. I와 O를 더 가깝게 지정하세요.')
  const bitrateMbps = (size === 360 ? 2.4 : size === 540 ? 4 : size === 720 ? 6 : 12) * (fps === 60 ? 1.5 : 1)
  if (videoSize(length, size, fps, Math.round(bitrateMbps * 10) / 10) > rangeBudget)
    throw Error('예상 용량이 128MiB를 넘습니다. 구간을 줄이거나 미리보기 해상도를 낮추세요.')
  return { size, fps, span: { a: span.a, b: span.b }, bitrateMbps: Math.round(bitrateMbps * 10) / 10 }
}

// One session-local picture strip. Keep audio in the live mixer, including on later gain changes.
export class PreviewCache {
  private current?: Task
  private listeners = new Set<() => void>()
  private launch: () => Worker
  constructor(launch = createRenderer) {
    this.launch = launch
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  get = () => this.current?.report
  private publish() {
    for (const listener of this.listeners) listener()
  }
  clear = () => {
    if (!this.current) return
    this.current.worker?.terminate()
    this.current = undefined
    this.publish()
  }
  keep(p: Project, size: number, fps: PreviewRate) {
    const job = this.current
    if (!job) return
    if (!samePictures(job.source, p) || job.report.fps !== fps || job.report.size !== size) this.clear()
    else job.source = p
  }
  hold(held: boolean) {
    const job = this.current
    if (job?.worker && job.report.state === 'rendering' && job.report.held !== held) {
      job.worker.postMessage({ previewHold: held })
      job.report = { ...job.report, held }
      this.publish()
    }
  }
  match(p: Project, step: number, size: number, enabled: boolean): RenderedPictures | undefined {
    const job = this.current
    if (
      !enabled ||
      !job?.file ||
      job.report.state !== 'ready' ||
      job.report.fps * step !== FPS ||
      job.report.size !== size ||
      !samePictures(job.source, p)
    )
      return
    const { a, b } = job.report
    return {
      file: job.file,
      span: { a, b },
      size,
      failed: () => {
        if (this.current !== job) return
        job.file = undefined
        job.report = {
          a,
          b,
          size,
          fps: job.report.fps,
          state: 'failed',
          error: '임시 영상을 읽을 수 없어 원본으로 재생합니다.',
        }
        this.publish()
      },
    }
  }
  render(p: Project, sources: Sources, span: Range | undefined, size: number, fps: PreviewRate) {
    const settings = previewSettings(p, span, size, fps)
    const data = renderSources(p, sources)
    const base = { ...settings.span, size, fps }
    const worker = this.launch()
    this.current?.worker?.terminate()
    const job: Task = { source: p, worker, report: { ...base, state: 'rendering', progress: 0, held: false } }
    this.current = job
    const finish = (error?: string, buffer?: ArrayBuffer) => {
      if (this.current !== job || job.worker !== worker) return
      worker.terminate()
      job.worker = undefined
      if (buffer && buffer.byteLength > 0 && buffer.byteLength <= rangeBudget) {
        job.file = new Blob([buffer], { type: 'video/mp4' })
        job.report = { ...base, state: 'ready', bytes: job.file.size }
      } else job.report = { ...base, state: 'failed', error: error ?? '미리보기 영상을 만들지 못했습니다.' }
      this.publish()
    }
    worker.onmessage = ({ data }) => {
      if (this.current !== job || job.worker !== worker || job.report.state !== 'rendering') return
      if (data.error) return finish(String(data.error))
      if (data.buffer instanceof ArrayBuffer)
        return finish(
          data.buffer.byteLength > rangeBudget
            ? '임시 영상이 128MiB를 넘어 저장하지 않았습니다. 구간을 줄이세요.'
            : undefined,
          data.buffer,
        )
      if (!Number.isFinite(data.progress)) return finish()
      const progress = Math.max(0, Math.min(0.99, Math.floor(data.progress * 100) / 100))
      if (progress !== job.report.progress) {
        job.report = { ...job.report, progress }
        this.publish()
      }
    }
    worker.onerror = () => finish('미리보기 렌더 도구를 열지 못했습니다.')
    worker.onmessageerror = () => finish()
    this.publish()
    try {
      worker.postMessage({ ...data, ...settings, picturesOnly: true })
    } catch (e) {
      finish(e instanceof Error ? e.message : undefined)
    }
  }
}
