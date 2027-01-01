import { assetIndex, timelineIndex, afterStart } from './frame-index.ts'
import { isVideo, isAudio } from './tracks.ts'
import type { Project } from './model.ts'
import { frames, type Frame, type Bank } from './media.ts'
import { reviewFrames } from './shuttle.ts'

// Budget against the heaviest picture in each visible video lane, including
// transition partners. Nested timelines and larger stacks keep their usual
// single-picture seek instead of retaining unbounded child layers.
export function stepPlan(p: Project, bank: Bank, start: number, end: number) {
  const assets = assetIndex(p.assets)
  const clips: Project['clips'] = []
  let pixels = 0
  for (const [lane, list] of timelineIndex(p.clips).byLane) {
    if (isAudio(lane) || p.muted[lane]) continue
    const lo = Math.max(0, afterStart(list, start) - 1)
    let first = lo
    if (first > 0 && list[first - 1].exit?.target === list[first]?.id) first--
    let last = lo
    while (last < list.length && list[last].start < end) last++
    if (last > lo && list[last - 1].exit && last < list.length) last++
    let largest = 0,
      extra = 0
    for (let i = first; i < last; i++) {
      const c = list[i]
      clips.push(c)
      if (!isVideo(lane) || c.disabled || c.adjustment) continue
      if (c.sequence) return
      const a = assets.get(c.visual?.id ?? c.asset)
      if (!a || a.kind === 'image') continue
      const size = bank.proxy?.files[a.id] ? 960 * 960 : a.width * a.height
      largest = Math.max(largest, size)
      if (c.exit || list[i - 1]?.exit?.target === c.id) extra = Math.max(extra, size)
    }
    pixels += largest + extra
  }
  if (pixels > 3840 * 2160) return
  return { view: { ...p, clips }, prefetch: pixels > 3 * 1920 * 1080 ? 1 : 3 }
}
type Direction = 1 | -1
type Stream = AsyncGenerator<Frame, void, unknown>
type Reader = (p: Project, bank: Bank, start: number, end: number) => Stream
type Window = {
  p: Project
  proxy?: Bank
  next: number
  direction: Direction
  stream: Stream
  abort: AbortController
  release: () => void
  remaining: number
  prefetch: number
  ahead: Promise<Frame | undefined>[]
}

// Only explicit single-frame steps keep a decoder warm. A scrub, a changed
// source, an edit and regular playback each end the previous reader. The
// monitor serializes reads, while reset() may arrive during an awaited read.
export class FrameSteps {
  private current?: Window
  private timer?: ReturnType<typeof setTimeout>
  private readonly read: Reader
  constructor(read: Reader = frames) {
    this.read = read
  }
  reset() {
    clearTimeout(this.timer)
    const w = this.current
    this.current = undefined
    if (!w) return
    w.abort.abort()
    for (const next of w.ahead) void next.then((frame) => frame?.close())
    void w.stream.return().then(w.release, w.release)
  }
  private open(p: Project, bank: Bank, f: number, dir: Direction, total: number) {
    const abort = new AbortController()
    const start = dir > 0 ? f : Math.max(0, f - 23)
    const limit = dir > 0 ? Math.min(total, f + 24) : f + 1
    const plan = stepPlan(p, bank, start, limit)
    if (!plan) return
    const stream =
      dir > 0
        ? this.read(plan.view, bank, f, limit)
        : reviewFrames(
            (start, end) => this.read(plan.view, bank, start, end),
            f,
            { a: start, b: limit },
            -1,
            false,
            abort.signal,
          )
    const w: Window = {
      p,
      remaining: limit - start,
      ahead: [],
      prefetch: dir > 0 ? 1 : plan.prefetch,
      proxy: bank.proxy,
      next: f,
      direction: dir,
      abort,
      stream,
      release: bank.holdPreview(),
    }
    this.current = w
    return w
  }
  async take(p: Project, bank: Bank, f: number, dir: Direction, total: number) {
    clearTimeout(this.timer)
    let w = this.current
    if (!w || w.p !== p || w.proxy !== bank.proxy || w.direction !== dir || w.next !== f) {
      this.reset()
      w = this.open(p, bank, f, dir, total)
      if (!w) return
    }
    const grab = () =>
      w.stream.next().then(
        (result) => (result.done ? undefined : result.value),
        () => undefined,
      )
    const next = w.ahead.shift() ?? grab()
    const frame = await next
    if (w !== this.current || !frame || frame.index !== f) {
      frame?.close()
      if (w === this.current) this.reset()
      return
    }
    w.next += dir
    if (--w.remaining === 0) {
      this.reset()
      return frame
    }
    while (w.ahead.length < Math.min(w.remaining, w.prefetch)) w.ahead.push(grab())
    this.timer = setTimeout(() => this.reset(), 550)
    return frame
  }
}
