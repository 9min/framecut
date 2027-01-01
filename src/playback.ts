import { type Project, type Range, FPS, duration, samePlayback, stop } from './model.ts'
import { timelineIndex, indexSize } from './frame-index.ts'
import { pacedFrame } from './paced-frame.ts'
import { position, handoff } from './repeat.ts'
import { PlayQueue, type Meter } from './play-queue.ts'
import { Bank, frames, type Frame } from './media.ts'
export class Monitor {
  bank = new Bank()
  meters = new Set<Meter>()
  audio?: AudioContext
  canvas: HTMLCanvasElement | null = null
  onTick = (_f: number) => {}
  onEnd = () => {}
  onError = (_s: string) => {}
  onReady = (_f: number) => {}
  seq = 0
  running = false
  private timer = 0
  private change?: (p: Project, end: number, span?: Range) => boolean
  private clean?: () => void
  private pending?: { p: Project; f: number; seq: number; at: number }
  private seeking = false
  private needsRefresh?: () => boolean
  pause(project: Project, head: number) {
    if (!this.running) return
    if (this.needsRefresh?.()) this.seek(project, head)
    else this.halt()
  }
  stats = {
    projectId: '',
    resolution: 0,
    firstMissed: null as number | null,
    cycles: 0,
    handoffs: 0,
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
        this.canvas!.dataset.frame = String(timeline)
        this.onReady(timeline)
      }
    } finally {
      frame.close()
    }
  }
  halt() {
    this.running = false
    this.seq++
    this.pending = undefined
    cancelAnimationFrame(this.timer)
    this.change = undefined
    this.needsRefresh = undefined
    this.clean?.()
    this.clean = undefined
  }
  seek(p: Project, f: number) {
    this.halt()
    // A previously displayed frame number cannot attest to a new project's first frame.
    if (this.canvas) delete this.canvas.dataset.frame
    const total = p.clips.length >= indexSize ? timelineIndex(p.clips).length : duration(p)
    if (!total) {
      const ctx = this.canvas?.getContext('2d')
      if (ctx) ctx.clearRect(0, 0, ctx.canvas!.width, ctx.canvas!.height)
      return
    }
    this.pending = { p, f: Math.min(f, total - 1), seq: this.seq, at: performance.now() }
    if (!this.seeking) void this.pull()
  }
  private async pull() {
    this.seeking = true
    while (this.pending) {
      const { p, f, seq, at } = this.pending
      this.pending = undefined
      const release = this.bank.holdPreview()
      try {
        for await (const picture of frames(p, this.bank, f, f + 1)) {
          if (seq === this.seq) {
            this.draw(picture)
            this.stats.seekMs.push(performance.now() - at)
            if (this.stats.seekMs.length > 300) this.stats.seekMs.shift()
          } else picture.close()
        }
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
  async play(p: Project, from: number, end = duration(p), restart?: number) {
    this.halt()
    if (from >= end) return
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
      resolution: this.canvas ? Math.min(this.canvas.width, this.canvas.height) : 0,
      firstMissed: null as number | null,
      cycles: 0,
      drawn: 0,
      missed: 0,
      starved: 0,
      maxGap: 0,
      underruns: 0,
      handoffs: 0,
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
    const create = (project: Project, a: number, b: number, span?: Range) =>
      new PlayQueue(ac, this.bank, project, a, span ? Infinity : b, this.meters, fail, span, this.canvas)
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
      let completed = 0
      let epoch = ac.currentTime + 0.055 - from / FPS
      active.pump(epoch, stats)
      const fade = 0.004
      let last = from - 1,
        prev = 0
      function countMissed(before: number) {
        if (before <= last + 1) return
        stats.firstMissed ??= position(last + 1, loop)
        stats.missed += before - last - 1
      }
      // Round the lead time up to a whole frame on the original audio clock.
      const nextFrame = (lead: number) =>
        Math.max(active.from, Math.ceil((ac.currentTime - epoch + lead) * FPS))
      const replace = (job: Revision, lead = 0.033) => {
        const { project, end: limit, requested, span } = job
        let boundary = nextFrame(lead)
        if (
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
        const next = handoff(boundary, epoch, loop, span)
        if (boundary >= active.end || next.from >= limit) {
          // A change too near the end to pre-roll cannot play the old tail.
          this.halt()
          this.onTick(Math.min(limit, position(Math.max(last, active.from), loop)))
          this.onEnd()
          this.seek(project, Math.min(limit, position(Math.max(last, active.from), loop)))
          return
        }
        const candidate = (preparing = create(project, next.from, limit, span))
        void candidate
          .prepare(2)
          .then(() => {
            if (!live() || preparing !== candidate) return
            preparing = undefined
            const { at } = next
            if (at - ac.currentTime < 0.014) {
              candidate.close()
              if (lead >= 1.2) {
                this.halt()
                this.onEnd()
                this.seek(project, Math.min(limit, position(Math.max(last, active.from), loop)))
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
      let previousDisplay: number | undefined
      const tick = (animation = performance.now()) => {
        if (!live()) return
        const now = performance.now(),
          clock = ac.currentTime
        let target = Math.floor((clock - epoch) * FPS + 1e-8)
        if (fading && clock >= fading.until) {
          fading.queue.close()
          fading = undefined
        }
        if (armed && clock + 1e-10 >= armed.at) {
          // Account for dropped outgoing frames before rebasing the queue index.
          countMissed(armed.boundary)
          last = armed.from - 1
          completed += armed.cycles
          epoch = armed.epoch
          loop = armed.span
          target = Math.floor((clock - epoch) * FPS + 1e-8)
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
        if (!armed && !fading && !loop && previousDisplay !== undefined && ac.state === 'running') {
          target = pacedFrame((clock - epoch) * FPS, last, animation - previousDisplay, active.end)
        }
        if (target > last) {
          const q = active.pictures
          while (q.length > 1 && q[1].index <= target) q.shift()!.close()
          if (q.length && q[0].index <= target) {
            const frame = q.shift()!
            countMissed(frame.index)
            last = frame.index
            stats.drawn++
            if (prev) {
              stats.maxGap = Math.max(stats.maxGap, now - prev)
              if (stats.frames.length < 18000) stats.frames.push(now - prev)
            }
            prev = now
            previousDisplay = animation
            const timeline = position(last, loop)
            stats.cycles = completed + (loop ? Math.floor((last - loop.a) / (loop.b - loop.a)) : 0)
            this.draw(frame, timeline)
            active.showLevels(last)
            this.onTick(timeline)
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
