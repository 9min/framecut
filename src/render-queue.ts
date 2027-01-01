import { movieClock, type MovieClock } from './movie-proof.ts'
import { isOutputRate } from './output-rates.ts'
import type { Project, Range } from './model.ts'
import type { Sources } from './media.ts'
import type { Format } from './delivery.ts'
import type { Receipt } from './delivery-review.tsx'
import { perVideoLimit, type FrameRate, type Edition } from './delivery-settings.ts'

export type RenderInput = {
  p: Project
  files: Sources
  size: number
  fps: FrameRate
  bitrateMbps?: number
  span: Range
  format: Format
  checkAudio: boolean
  editions?: Edition[]
}

export type Info = {
  name: string
  mime: string
  summary: string
  revision: number
  estimate: number
}

type Job = Info & {
  id: number
  projectId: string
  status: 'waiting' | 'rendering' | 'ready' | 'failed' | 'canceled'
  progress: number
  lane?: Edition
  file?: Blob
  previewHold?: boolean
  receipt?: Receipt
  movie?: MovieClock
  origin?: WeakRef<Project>
  downloaded?: boolean
  error?: string
}

type State = { paused: boolean; jobs: Job[] }
export const maxJobs = 12
export const createRenderer = () =>
  new Worker(new URL('./export.worker.ts', import.meta.url), { type: 'module' })

export function reserved(jobs: Job[]) {
  return jobs.reduce((sum, j) => sum + (j.file?.size ?? j.estimate), 0)
}

export function needsSaving(jobs: Job[]) {
  return jobs.some(
    (j) => j.status === 'rendering' || j.status === 'waiting' || (j.status === 'ready' && !j.downloaded),
  )
}

// Only the status surface subscribes. A worker progress message never repaints the editor.
export class RenderQueue {
  private state: State = { paused: false, jobs: [] }
  private sequence = 0
  private inputs = new Map<number, RenderInput>()
  private listeners = new Set<() => void>()
  private worker?: Worker
  private playing = false
  private playbackFirst = true
  get prioritizePlayback() {
    return this.playbackFirst
  }
  setPriority(prefer: boolean) {
    if (this.playbackFirst === prefer) return
    this.playbackFirst = prefer
    this.syncPlayback()
  }
  preview(playing: boolean) {
    if (playing === this.playing) return
    this.playing = playing
    if (this.playbackFirst) this.syncPlayback()
  }
  private syncPlayback() {
    const hold = this.playing && this.playbackFirst
    if (this.worker) {
      this.worker.postMessage({ previewHold: hold })
      const current = this.state.jobs.find((j) => j.status === 'rendering')!
      if (!!current.previewHold !== hold) this.update(current.id, { previewHold: hold || undefined })
    } else if (!hold && this.state.jobs.length) this.next()
  }
  private launch: () => Worker
  constructor(launch = createRenderer) {
    this.launch = launch
  }
  get = () => this.state
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  // A connected client only sees anonymous status for its own project.
  status(projectId: string) {
    const jobs = this.state.jobs.filter((j) => j.projectId === projectId)
    return jobs.length
      ? {
          paused: this.state.paused,
          jobs: jobs.map(({ id, status, progress, revision, downloaded, previewHold, movie }) => ({
            ...(movie ? { movie: { fps: movie.fps, frames: movie.count } } : {}),
            id,
            status,
            progress,
            revision,
            downloaded,
            previewHold,
          })),
        }
      : undefined
  }
  private publish(jobs: Job[], paused = this.state.paused) {
    this.state = { jobs, paused }
    for (const fn of this.listeners) fn()
  }
  private update(id: number, attrs: Partial<Job>) {
    this.publish(this.state.jobs.map((j) => (j.id === id ? { ...j, ...attrs } : j)))
  }
  request(id: number) {
    return this.inputs.get(id)
  }
  proof(projectId: string, id: number, frame = 1) {
    const job = this.state.jobs.find((j) => j.projectId === projectId && j.id === id)
    if (!job?.movie || !job.file) throw Error('이 프로젝트에서 완료된 단일 MP4 작업을 선택하세요.')
    if (!Number.isSafeInteger(frame) || frame < 1 || frame > job.movie.count)
      throw Error('출력 프레임 번호는 1부터 ' + job.movie.count + '까지입니다.')
    return { id, frame }
  }
  add(input: RenderInput, info: Info, hold = false, origin?: Project) {
    const { jobs } = this.state
    if (jobs.length >= maxJobs)
      throw Error('대기열에서 이전 작업을 지워 주세요. 최대 ' + maxJobs + '개까지 추가할 수 있습니다.')
    if (
      !Number.isFinite(info.estimate) ||
      info.estimate <= 0 ||
      reserved(jobs) + info.estimate > perVideoLimit
    )
      throw Error('대기열 예상 용량이 512MiB를 넘습니다. 이전 결과를 저장하고 지우거나 디스크에 바로 쓰세요.')
    const id = ++this.sequence
    // RenderInput holds an immutable document and a private map of original Blobs.
    this.inputs.set(id, input)
    this.publish(
      [
        ...jobs,
        {
          ...info,
          id,
          projectId: input.p.id,
          origin: origin ? new WeakRef(origin) : undefined,
          status: 'waiting',
          progress: 0,
        },
      ],
      hold || this.state.paused,
    )
    this.next()
    return id
  }
  pause(paused: boolean) {
    this.publish(this.state.jobs, paused)
    this.next()
  }
  cancel(id: number) {
    const job = this.state.jobs.find((j) => j.id === id)
    if (!job || (job.status !== 'waiting' && job.status !== 'rendering')) return
    if (job.status === 'rendering') this.stop()
    this.update(id, { status: 'canceled', previewHold: undefined, lane: undefined, progress: 0 })
    this.next()
  }
  retry(id: number) {
    const job = this.state.jobs.find((j) => j.id === id)
    if (!job || (job.status !== 'failed' && job.status !== 'canceled')) return
    this.publish([
      ...this.state.jobs.filter((j) => j.id !== id),
      { ...job, status: 'waiting', error: undefined, progress: 0, lane: undefined },
    ])
    this.next()
  }
  move(id: number, delta: 1 | -1) {
    const jobs = this.state.jobs.slice()
    const waiting = jobs.filter((j) => j.status === 'waiting')
    const from = waiting.findIndex((j) => j.id === id)
    if (from < 0 || !waiting[from + delta]) return
    const a = jobs.indexOf(waiting[from]),
      b = jobs.indexOf(waiting[from + delta])
    ;[jobs[a], jobs[b]] = [jobs[b], jobs[a]]
    this.publish(jobs)
  }
  downloaded(id: number) {
    if (this.state.jobs.some((j) => j.id === id && j.status === 'ready'))
      this.update(id, { downloaded: true })
  }
  remove(id: number) {
    const job = this.state.jobs.find((j) => j.id === id)
    if (!job || job.status === 'rendering') return
    this.inputs.delete(id)
    const jobs = this.state.jobs.filter((j) => j.id !== id)
    this.publish(jobs, jobs.length ? this.state.paused : false)
  }
  private stop() {
    const worker = this.worker
    this.worker = undefined
    worker?.terminate()
  }
  private next() {
    if (this.worker || this.state.paused || (this.playing && this.playbackFirst)) return
    const job = this.state.jobs.find((j) => j.status === 'waiting')
    if (!job) return
    const { id } = job
    const request = this.inputs.get(id)!
    const fail = (error: string) => {
      this.stop()
      this.update(id, { status: 'failed', error, previewHold: undefined, lane: undefined })
      this.next()
    }
    try {
      const w = this.launch()
      this.worker = w
      this.update(id, { status: 'rendering' })
      w.onerror = (e) => {
        if (this.worker === w) fail(e.message || '출력 도구를 열 수 없습니다. 연결을 확인하세요.')
      }
      w.onmessageerror = () => {
        if (this.worker === w) fail('출력 결과를 읽지 못했습니다.')
      }
      let last = -1
      w.onmessage = ({ data }) => {
        if (this.worker !== w) return
        if (data.error) return fail(data.error)
        if (data.file || data.buffer) {
          const file: Blob = data.file ?? new Blob([data.buffer], { type: job.mime })
          const { span, format } = request
          const receipt =
            request.checkAudio && format !== 'png'
              ? {
                  projectId: job.projectId,
                  revision: job.revision,
                  source: file,
                  name: job.name,
                  format,
                  before: data.before,
                  start: span.a,
                  frames: span.b - span.a,
                }
              : undefined
          this.stop()
          this.inputs.delete(id)
          this.update(id, {
            status: 'ready',
            progress: 1,
            file,
            movie:
              format === 'mp4' && !request.editions && isOutputRate(request.fps)
                ? movieClock(request.fps, span)
                : undefined,
            receipt,
            previewHold: undefined,
            lane: undefined,
          })
          this.next()
        } else if (Number.isFinite(data.progress)) {
          const value = Math.min(99, Math.max(0, Math.floor(data.progress * 100)))
          if (last !== value || data.lane !== this.state.jobs.find((j) => j.id === id)?.lane) {
            last = value
            this.update(id, { progress: value / 100, lane: data.lane })
          }
        } else fail('결과 파일을 만들지 못했습니다.')
      }
      w.postMessage(request)
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e))
    }
  }
}
export const renders = new RenderQueue()
