import { type Project, type Range, FPS, duration, samePlayback, samePictures, stop } from './model.ts'
import { timelineIndex, indexSize } from './frame-index.ts'
import { pacedFrame } from './paced-frame.ts'
import { position, handoff } from './repeat.ts'
import { PlayQueue, type Meter } from './play-queue.ts'
import type { ReviewSpeed } from './shuttle.ts'
import { PausedPosition, type PausedFrames } from './paused-frames.ts'
import { Bank, frames, type Frame } from './media.ts'
import { PreviewCache } from './preview-cache.ts'
import { preparedFrames } from './preview-frames.ts'
export type PreviewRate = 30 | 60
export class Monitor {
  bank = new Bank()
  previewCache = new PreviewCache()
  meters = new Set<Meter>()
  audio?: AudioContext
  canvas: HTMLCanvasElement | null = null
  onTick = (_f: number) => {}
  onEnd = () => {}
  onError = (_s: string) => {}
  onReady = (_f: number) => {}
  seq = 0
  running = false
  reviewSpeed?: ReviewSpeed
  private timer = 0
  private change?: (p: Project, end: number, span?: Range) => boolean
  private clean?: () => void
  private paused = new PausedPosition()
  private steps?: import('./stepping.ts').FrameSteps
  private pending?: {
    p: Project
    f: number
    seq: number
    at: number
    cache?: PausedFrames
    step: 0 | 1 | -1
    total: number
  }
  private seeking = false
  private needsRefresh?: () => boolean
  releasePaused() {
    this.steps?.reset()
    this.paused.reset()
  }
  pause(project: Project, head: number) {
    if (!this.running) return
    if (this.needsRefresh?.() || this.canvas?.dataset.half) this.seek(project, head)
    else this.halt()
  }
  stats = {
    projectId: '',
    rate: FPS as PreviewRate,
    resolution: 0,
    firstMissed: null as number | null,
    cycles: 0,
    handoffs: 0,
    audioHandoffs: 0,
    movedAudio: 0,
    switchMs: [] as number[],
    canceled: 0,
    retries: 0,
    drawn: 0,
    missed: 0,
    starved: 0,
    maxGap: 0,
    underruns: 0,
    seekMs: [] as number[],
    frames: [] as number[],
  }
  draw(frame: Frame, timeline = frame.index) {
    try {
      const ctx = this.canvas?.getContext('2d', { alpha: false })
      if (ctx) {
        frame.draw(ctx)
        // A second picture may be presented between two edit frames. Keep
        // commands, timeline state, selection and timecode on integer frames.
        const edit = Math.floor(timeline)
        const data = this.canvas!.dataset
        if (timeline !== edit) data.half = '1'
        else if (data.half) delete data.half
        if (timeline === edit || data.frame !== String(edit)) data.frame = String(edit)
        this.onReady(edit)
      }
    } finally {
      frame.close()
    }
  }
  halt() {
    this.releasePaused()
    this.interrupt()
  }
  private interrupt() {
    this.running = false
    this.reviewSpeed = undefined
    this.seq++
    this.pending = undefined
    cancelAnimationFrame(this.timer)
    this.change = undefined
    this.needsRefresh = undefined
    this.clean?.()
    this.clean = undefined
  }
  seek(p: Project, f: number, step: 0 | 1 | -1 = 0) {
    if (!step) this.steps?.reset()
    this.interrupt()
    // A previously displayed frame number cannot attest to a new project's first frame.
    if (this.canvas) delete this.canvas.dataset.frame
    const total = p.clips.length >= indexSize ? timelineIndex(p.clips).length : duration(p)
    if (!total) {
      this.releasePaused()
      const ctx = this.canvas?.getContext('2d')
      if (ctx) ctx.clearRect(0, 0, ctx.canvas!.width, ctx.canvas!.height)
      return
    }
    f = Math.min(f, total - 1)
    this.pending = {
      p,
      f,
      step,
      total,
      seq: this.seq,
      at: performance.now(),
      cache: this.paused.request(p.id, f),
    }
    if (!this.seeking) void this.pull()
  }
  private async pull() {
    this.seeking = true
    while (this.pending) {
      const { p, f, seq, at, cache, step, total } = this.pending
      this.pending = undefined
      const release = this.bank.holdPreview()
      try {
        const show = (picture: Frame) => {
          if (seq === this.seq) {
            this.draw(picture)
            this.stats.seekMs.push(performance.now() - at)
            if (this.stats.seekMs.length > 300) this.stats.seekMs.shift()
          } else picture.close()
        }
        if (step) {
          if (!this.steps) {
            const module = await import('./stepping.ts').catch(() => undefined)
            if (seq !== this.seq) continue
            if (module) this.steps = new module.FrameSteps()
          }
          const frame = await this.steps?.take(p, this.bank, f, step, total)
          if (frame) {
            show(frame)
            continue
          }
          if (seq !== this.seq) continue
        }
        for await (const picture of frames(p, this.bank, f, f + 1, false, 1, cache)) show(picture)
      } catch (e) {
        if (seq === this.seq) this.onError(String(e))
      } finally {
        release()
      }
    }
    this.seeking = false
  }
  revise(p: Project, span?: Range) {
    return this.change?.(p, span ? Infinity : duration(p), span) ?? false
  }
  async shuttle(p: Project, from: number, span: Range, speed: ReviewSpeed, repeat: boolean) {
    this.halt()
    const seq = this.seq
    this.running = true
    this.reviewSpeed = speed
    this.needsRefresh = () => !this.canvas?.dataset.frame
    for (const meter of this.meters) meter(0, 0, true)
    try {
      const { review } = await import('./shuttle.ts')
      if (seq !== this.seq) return
      this.clean = review(this, this.bank, p, from, span, speed, repeat)
    } catch {
      if (seq !== this.seq) return
      this.halt()
      this.onError('셔틀 재생을 열지 못했습니다. 연결을 확인하고 다시 시도하세요.')
      this.onEnd()
    }
  }
  async play(p: Project, from: number, end = duration(p), restart?: number, rate: PreviewRate = 30) {
    this.halt()
    if (from >= end) return
    const step = FPS / rate
    const present = (seconds: number) => Math.floor(seconds * rate + 1e-8) * step
    let loop =
      restart !== undefined && restart >= 0 && restart <= from && restart < end
        ? { a: restart, b: end }
        : undefined
    const seq = this.seq
    const live = () => this.seq === seq
    this.running = true
    for (const meter of this.meters) meter(0, 0, true)
    const ac = (this.audio ??= new AudioContext())
    const stats = (this.stats = {
      projectId: p.id,
      rate,
      resolution: this.canvas ? Math.min(this.canvas.width, this.canvas.height) : 0,
      firstMissed: null as number | null,
      cycles: 0,
      drawn: 0,
      missed: 0,
      starved: 0,
      maxGap: 0,
      underruns: 0,
      handoffs: 0,
      audioHandoffs: 0,
      movedAudio: 0,
      canceled: 0,
      retries: 0,
      switchMs: [] as number[],
      seekMs: this.stats.seekMs,
      frames: [] as number[],
    })
    const fail = (e: unknown) => {
      if (!live()) return
      this.halt()
      this.onError(String(e))
      this.onEnd()
    }
    const create = (project: Project, a: number, b: number, span?: Range, soundOnly = false) => {
      const cache = this.previewCache.match(
        project,
        step,
        stats.resolution,
        !soundOnly && !this.bank.bypassColor,
      )
      return new PlayQueue(
        ac,
        this.bank,
        project,
        a,
        span ? Infinity : b,
        this.meters,
        fail,
        span,
        this.canvas,
        step,
        soundOnly,
        cache ? preparedFrames(cache) : frames,
      )
    }
    type Revision = { project: Project; end: number; span?: Range; requested: number }
    let active = create(p, from, end, loop)
    let preparing: PlayQueue | undefined
    let armed:
      (ReturnType<typeof handoff> & { queue: PlayQueue; span?: Range; requested: number }) | undefined
    let fading: { queue: PlayQueue; until: number } | undefined
    let latest: Revision | undefined
    this.needsRefresh = () => !!preparing || !!armed
    const release = this.bank.holdPreview()
    this.clean = () => {
      active.close()
      preparing?.close()
      armed?.queue.close()
      fading?.queue.close()
      release()
      latest = undefined
    }
    try {
      await Promise.all([ac.resume(), active.prepare()])
      if (!live()) return
      // A 60 Hz display has no spare refresh between 60 fps pictures.
      // Align the audio start between refreshes, leaving half a frame of
      // headroom on either side for clock quantization and callback jitter.
      if (rate === 60) {
        await new Promise<number>((resolve) => requestAnimationFrame(resolve))
        if (!live()) return
      }
      let completed = 0
      let epoch = ac.currentTime + (rate === 60 ? 3.5 / rate : 0.055) - from / FPS
      active.pump(epoch, stats)
      const fade = 0.004
      let last = from - step,
        prev = 0
      function countMissed(before: number) {
        if (before <= last + step) return
        stats.firstMissed ??= Math.floor(position(last + step, loop))
        stats.missed += (before - last) / step - 1
      }
      // Round the lead time up to a whole frame on the original audio clock.
      const nextFrame = (lead: number) =>
        Math.max(active.from, Math.ceil((ac.currentTime - epoch + lead) * FPS))
      const replace = (job: Revision, retryLead?: number) => {
        const { project, end: limit, requested, span } = job
        const soundOnly = !loop && !span && limit === active.end && samePictures(active.project, project)
        let lead = retryLead ?? (soundOnly ? 0.022 : 0.033)
        let boundary = nextFrame(lead)
        if (
          !soundOnly &&
          lead < 0.085 &&
          (loop ||
            span ||
            project.clips.some(
              (c) =>
                c.asset &&
                !c.disabled &&
                !project.muted[c.lane] &&
                c.start < boundary + 6 &&
                stop(c) > boundary,
            ))
        ) {
          lead = 0.085
          boundary = nextFrame(lead)
        }
        let next = handoff(boundary, epoch, loop, span)
        if (boundary >= active.end || next.from >= limit) {
          // A change too near the end to pre-roll cannot play the old tail.
          this.halt()
          this.onTick(Math.min(limit, position(Math.floor(Math.max(last, active.from)), loop)))
          this.onEnd()
          this.seek(project, Math.min(limit, position(Math.floor(Math.max(last, active.from)), loop)))
          return
        }
        const candidate = (preparing = create(project, next.from, limit, span, soundOnly))
        void candidate
          .prepare(2)
          .then(() => {
            if (!live() || preparing !== candidate) return
            preparing = undefined
            // A slow read can miss the first clock boundary. Reuse its valid
            // suffix and schedule the fade at the next safe audio frame.
            if (soundOnly && next.at - ac.currentTime < 0.014) {
              const later = nextFrame(0.022)
              if (later < limit && candidate.moveAudioBoundary(later)) {
                next = handoff(later, epoch)
                stats.movedAudio++
              }
            }
            const { at } = next
            if (at - ac.currentTime < 0.014) {
              candidate.close()
              if (lead >= 1.2) {
                this.halt()
                this.onEnd()
                this.seek(project, Math.min(limit, position(Math.floor(Math.max(last, active.from)), loop)))
                return
              }
              stats.retries++
              replace(job, lead * 2)
              return
            }
            armed = { queue: candidate, ...next, requested, span }
            candidate.bus.gain.setValueAtTime(0, at)
            candidate.bus.gain.linearRampToValueAtTime(1, at + fade)
            active.bus.gain.setValueAtTime(1, at)
            active.bus.gain.linearRampToValueAtTime(0, at + fade)
            candidate.pump(next.epoch, stats)
          })
          .catch((e) => {
            if (!candidate.closed) fail(e)
          })
      }
      this.change = (project, limit, span) => {
        const boundary = nextFrame(loop || span ? 0.085 : 0.033)
        if (!live() || boundary >= active.end || position(boundary, loop) >= limit) return false
        const job = { project, end: limit, span, requested: performance.now() }
        // Before the handoff reaches the audio thread, a burst of edits
        // (especially undo/redo) can cancel it without touching the old clock.
        if (armed && armed.at - ac.currentTime > 0.02) {
          active.bus.gain.cancelScheduledValues(armed.at)
          armed.queue.close()
          armed = undefined
          stats.canceled++
        }
        if (armed) {
          if (latest) stats.canceled++
          latest = job
        } else {
          if (preparing) {
            stats.canceled++
            preparing.close()
            preparing = undefined
          }
          if (
            !samePlayback(active.project, project) ||
            active.end !== limit ||
            loop?.a !== span?.a ||
            loop?.b !== span?.b
          )
            replace(job)
        }
        return live()
      }
      let previousDisplay: number | undefined,
        previousAudio = 0
      const tick = (animation = performance.now()) => {
        if (!live()) return
        const now = performance.now(),
          clock = ac.currentTime
        let target = present(clock - epoch)
        if (fading && clock >= fading.until) {
          fading.queue.close()
          fading = undefined
        }
        if (armed && clock + 1e-10 >= armed.at) {
          // Account for dropped outgoing frames before rebasing the queue index.
          if (armed.queue.inheritVideo(active)) stats.audioHandoffs++
          else {
            countMissed(armed.boundary)
            last = armed.from - step
          }
          completed += armed.cycles
          epoch = armed.epoch
          loop = armed.span
          target = present(clock - epoch)
          if (clock >= armed.at + fade) active.close()
          else fading = { queue: active, until: armed.at + fade }
          active = armed.queue
          stats.handoffs++
          if (stats.switchMs.length < 300) stats.switchMs.push(now - armed.requested)
          armed = undefined
          if (latest) {
            const job = latest
            latest = undefined
            replace(job)
            if (!live()) return
          }
        }
        if (target >= active.end) {
          countMissed(active.end)
          this.halt()
          this.onTick(active.end)
          this.onEnd()
          return
        }
        if (
          // A microphone handoff never moves the picture clock. Keep normal
          // display pacing on both sides of the audio fade.
          !armed?.queue.ownsVideo &&
          !fading?.queue.ownsVideo &&
          (!loop || rate === 60) &&
          (previousDisplay !== undefined || rate === 60) &&
          ac.state === 'running'
        ) {
          target =
            step *
            pacedFrame(
              (clock - epoch) * rate,
              last / step,
              previousDisplay === undefined ? undefined : animation - previousDisplay,
              active.end / step,
              rate,
              (clock - previousAudio) * rate,
            )
        }
        if (target > last) {
          const q = active.pictures
          while (q.length > 1 && q[1].index <= target) q.shift()!.close()
          if (q.length && q[0].index <= target) {
            const frame = q.shift()!
            const changed = Math.floor(frame.index) !== Math.floor(last)
            countMissed(frame.index)
            last = frame.index
            stats.drawn++
            if (prev) {
              stats.maxGap = Math.max(stats.maxGap, now - prev)
              if (stats.frames.length < 18000) stats.frames.push(now - prev)
            }
            prev = now
            previousDisplay = animation
            previousAudio = clock
            const timeline = position(last, loop)
            stats.cycles = completed + (loop ? Math.floor((last - loop.a) / (loop.b - loop.a)) : 0)
            this.draw(frame, timeline)
            if (changed) {
              active.showLevels(Math.floor(last))
              this.onTick(Math.floor(timeline))
            }
          } else if (q.length === 0) stats.starved++
        }
        active.pump(epoch, stats)
        this.timer = requestAnimationFrame(tick)
      }
      tick()
    } catch (e) {
      fail(e)
    }
  }
}
