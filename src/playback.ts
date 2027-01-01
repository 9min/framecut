import { type Project, FPS, duration, SR } from './model.ts'
import { audible, Bank, frames, mix, type Frame } from './media.ts'
export class Monitor {
  bank = new Bank()
  meters = new Set<(l: number, r: number, reset?: boolean) => void>()
  audio?: AudioContext
  canvas: HTMLCanvasElement | null = null
  onTick = (_f: number) => {}
  onEnd = () => {}
  onError = (_s: string) => {}
  onReady = (_f: number) => {}
  seq = 0
  running = false
  private timer = 0
  private bus?: GainNode
  private clean?: () => void
  private pending?: { p: Project; f: number; seq: number; at: number }
  private seeking = false
  stats = {
    drawn: 0,
    missed: 0,
    starved: 0,
    maxGap: 0,
    underruns: 0,
    seekMs: [] as number[],
    frames: [] as number[],
  }
  draw(frame: Frame) {
    try {
      const ctx = this.canvas?.getContext('2d', { alpha: false })
      if (ctx) {
        frame.draw(ctx)
        this.canvas!.dataset.frame = String(frame.index)
        this.onReady(frame.index)
      }
    } finally {
      frame.close()
    }
  }
  halt() {
    this.bank.clearRetired()
    this.running = false
    this.seq++
    this.pending = undefined
    cancelAnimationFrame(this.timer)
    this.bus?.disconnect()
    this.bus = undefined
    this.clean?.()
    this.clean = undefined
  }
  seek(p: Project, f: number) {
    this.halt()
    // A previously displayed frame number cannot attest to a new project's first frame.
    if (this.canvas) delete this.canvas.dataset.frame
    if (!duration(p)) {
      const ctx = this.canvas?.getContext('2d')
      if (ctx) ctx.clearRect(0, 0, ctx.canvas!.width, ctx.canvas!.height)
      return
    }
    this.pending = { p, f: Math.min(f, duration(p) - 1), seq: this.seq, at: performance.now() }
    if (!this.seeking) void this.pull()
  }
  private async pull() {
    this.seeking = true
    while (this.pending) {
      const { p, f, seq, at } = this.pending
      this.pending = undefined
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
      }
    }
    this.seeking = false
  }
  async play(p: Project, from: number, end = duration(p)) {
    this.halt()
    const seq = this.seq,
      live = () => seq === this.seq
    this.running = true
    const levels = new Map<number, [number, number]>()
    for (const meter of this.meters) meter(0, 0, true)
    const q: Frame[] = []
    const source = frames(p, this.bank, from, end),
      sound = mix(p, this.bank, from, end)
    const hasSound = audible(p).length > 0
    const ac = (this.audio ??= new AudioContext())
    const bus = (this.bus = ac.createGain())
    bus.connect(ac.destination)
    const stats = (this.stats = {
      drawn: 0,
      missed: 0,
      starved: 0,
      underruns: 0,
      maxGap: 0,
      seekMs: this.stats.seekMs,
      frames: [] as number[],
    })
    this.clean = () => {
      q.splice(0).forEach((f) => f.close())
      void source.return(undefined).catch((e) => this.onError(String(e)))
      void sound.return(undefined).catch((e) => this.onError(String(e)))
    }
    const fail = (e: unknown) => {
      if (live()) {
        this.halt()
        this.onError(String(e))
        this.onEnd()
      }
    }
    let busy = false,
      done = false
    const fill = async () => {
      if (busy || done) return
      busy = true
      try {
        while (q.length < 5 && live()) {
          const r = await source.next()
          if (r.done) {
            done = true
            break
          }
          if (!live()) {
            r.value.close()
            break
          }
          q.push(r.value)
        }
      } finally {
        busy = false
      }
    }
    let scheduled = 0,
      scheduling = false,
      exhausted = false,
      start = 0
    const schedule = async () => {
      if (!hasSound || scheduling || exhausted) return
      scheduling = true
      try {
        while (scheduled < ac.currentTime + 0.7 && live()) {
          const s = (await sound.next()).value
          if (!s) {
            exhausted = true
            break
          }
          if (!live()) break
          if (this.meters.size) {
            const first = Math.round(s.timestamp * FPS)
            for (let i = 0; i < s.samples.length; i += (2 * SR) / FPS) {
              let left = 0,
                right = 0
              for (let j = i; j < i + (2 * SR) / FPS; j += 2) {
                left = Math.max(left, Math.abs(s.samples[j]))
                right = Math.max(right, Math.abs(s.samples[j + 1]))
              }
              levels.set(first + (i * FPS) / (2 * SR), [left, right])
            }
          }
          const buf = ac.createBuffer(2, s.samples.length / 2, SR)
          for (let k = 0; k < 2; k++) {
            const ch = buf.getChannelData(k)
            for (let i = 0; i < ch.length; i++) ch[i] = s.samples[i * 2 + k]
          }
          const player = ac.createBufferSource()
          player.buffer = buf
          player.connect(bus)
          if (!start) start = ac.currentTime + 0.055
          const when = start + s.timestamp - from / FPS,
            late = Math.max(0, ac.currentTime - when)
          if (late > 0.001) stats.underruns++
          if (late < buf.duration) player.start(when, late)
          scheduled = when + buf.duration
        }
      } finally {
        scheduling = false
      }
    }
    try {
      await Promise.all([ac.resume(), fill()])
      if (!live()) return
      if (hasSound) await schedule()
      if (!start) start = ac.currentTime + 0.015
      if (!live()) return
      let last = from - 1,
        prev = 0
      const tick = () => {
        if (!live()) return
        const now = performance.now(),
          target = from + Math.floor((ac.currentTime - start) * FPS)
        if (target >= end) {
          stats.missed += end - 1 - last
          this.halt()
          this.onTick(end)
          this.onEnd()
          return
        }
        if (target > last) {
          while (q.length > 1 && q[1].index <= target) q.shift()!.close()
          if (q.length && q[0].index <= target) {
            const fr = q.shift()!
            stats.missed += fr.index - last - 1
            last = fr.index
            stats.drawn++
            if (prev) {
              stats.maxGap = Math.max(stats.maxGap, now - prev)
              if (stats.frames.length < 18000) stats.frames.push(now - prev)
            }
            prev = now
            this.draw(fr)
            if (levels.size) {
              let l = 0,
                r = 0
              for (const [idx, pair] of levels) {
                if (idx > last) break
                l = Math.max(l, pair[0])
                r = Math.max(r, pair[1])
                levels.delete(idx)
              }
              for (const meter of this.meters) meter(l, r)
            }
            this.onTick(last)
          } else if (q.length === 0) stats.starved++
        }
        void fill().catch(fail)
        if (ac.currentTime + 0.4 > scheduled) void schedule().catch(fail)
        this.timer = requestAnimationFrame(tick)
      }
      tick()
    } catch (e) {
      fail(e)
    }
  }
}
