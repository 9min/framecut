import { FPS, type Project, type Range } from './model.ts'
import { frames, type Bank, type Frame } from './media.ts'
import type { Monitor } from './playback.ts'

export type ReviewSpeed = -4 | -2 | -1 | 2 | 4
type Read = (from: number, end: number) => AsyncGenerator<Frame, void, unknown>

// Decode small forward windows for reverse viewing, so each source decoder
// can follow its normal timestamp order. Keep ordinary edit-frame sampling
// for retimed media, motion, handles and nested sequences at every speed.
export async function* reviewFrames(
  read: Read,
  start: number,
  range: Range,
  speed: ReviewSpeed,
  repeat: boolean,
  signal: AbortSignal,
): AsyncGenerator<Frame, void, unknown> {
  const { a, b } = range
  if (a >= b || start < a || start >= b) throw Error('셔틀 재생 범위를 확인하세요.')
  const step = Math.abs(speed)
  let cursor = start
  do {
    if (speed > 0) {
      for await (const frame of read(cursor, b)) {
        if (signal.aborted) {
          frame.close()
          return
        }
        if ((frame.index - cursor) % step === 0 || frame.index === b - 1) yield frame
        else frame.close()
        if (signal.aborted) return
      }
      cursor = a
    } else {
      while (cursor >= a && !signal.aborted) {
        const block: Frame[] = []
        const first = Math.max(a, cursor - 3 * step)
        try {
          for await (const frame of read(first, cursor + 1)) {
            if (signal.aborted) {
              frame.close()
              return
            }
            if ((cursor - frame.index) % step === 0 || frame.index === a) block.push(frame)
            else frame.close()
          }
          while (block.length && !signal.aborted) yield block.pop()!
        } finally {
          for (const f of block) f.close()
        }
        cursor = first === a ? a - 1 : Math.max(a, first - step)
      }
      cursor = b - 1
    }
  } while (repeat && !signal.aborted)
}

export function review(
  m: Monitor,
  bank: Bank,
  p: Project,
  from: number,
  span: Range,
  speed: ReviewSpeed,
  repeat: boolean,
) {
  const ctrl = new AbortController()
  const release = bank.holdPreview()
  const reader = reviewFrames((i, j) => frames(p, bank, i, j), from, span, speed, repeat, ctrl.signal)
  const ready: Frame[] = []
  let busy = false,
    done = false,
    stopped = false,
    raf = 0
  let due: number | undefined
  function end(error?: unknown) {
    if (stopped) return
    m.halt()
    if (error) m.onError(String(error))
    else if (done) m.onTick(speed < 0 ? span.a : span.b)
    m.onEnd()
  }
  async function fill() {
    if (busy || done || stopped) return
    busy = true
    try {
      while (!stopped && ready.length < 2) {
        const next = await reader.next()
        if (next.done) {
          done = true
          break
        }
        if (stopped) next.value.close()
        else ready.push(next.value)
      }
    } catch (e) {
      end(e)
    } finally {
      busy = false
    }
  }
  function tick(now: number) {
    if (stopped) return
    try {
      if (due === undefined || now + 0.1 >= due) {
        const frame = ready.shift()
        if (frame) {
          m.draw(frame)
          m.onTick(frame.index)
          due = Math.max((due ?? now) + 1000 / FPS, now + 500 / FPS)
          void fill()
        } else if (done) {
          end()
          return
        }
      }
      if (!stopped) raf = requestAnimationFrame(tick)
    } catch (e) {
      end(e)
    }
  }
  void fill()
  raf = requestAnimationFrame(tick)
  return () => {
    stopped = true
    ctrl.abort()
    cancelAnimationFrame(raf)
    for (const f of ready.splice(0)) f.close()
    void reader.return().then(release, release)
  }
}
