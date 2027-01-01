import { Bank, frames, type Frame, type Sources } from './media.ts'
import { fitAspect, type Project } from './model.ts'
import { editTicks, outputTiming, type FrameRate } from './output-rates.ts'

export type Inspection = {
  p: Project
  files: Sources
  size: number
  fps: FrameRate
  a: number
  b: number
}
const bank = new Bank()
let config: Inspection
let ctx: OffscreenCanvasRenderingContext2D
let preview: OffscreenCanvasRenderingContext2D
let reader: AsyncGenerator<Frame> | undefined
let next = -1
let pending: number | undefined
let busy = false

// One decoder pass for adjacent steps. Random access restarts at the
// requested output timestamp, including the in point and fractional step.
async function paint(index: number) {
  const { p, a, b, fps } = config
  const { step, ticks, count } = outputTiming(fps, b - a)
  if (!Number.isSafeInteger(index) || index < 0 || index >= count)
    throw Error('출력 범위 안에서 프레임을 선택하세요.')
  const edit = a + (index * ticks) / editTicks
  if (!reader || index !== next) {
    await reader?.return(undefined)
    reader = undefined
    if (pending !== undefined) return
    reader = frames(p, bank, edit, b, false, step)
  }
  const item = await reader.next()
  if (item.done) throw Error('출력 프레임을 찾지 못했습니다.')
  next = index + 1
  const frame = item.value
  try {
    if (pending !== undefined) return
    frame.draw(ctx)
    preview.drawImage(ctx.canvas, 0, 0, preview.canvas.width, preview.canvas.height)
    const bitmap = preview.canvas.transferToImageBitmap()
    self.postMessage({ index, bitmap }, { transfer: [bitmap] })
  } finally {
    frame.close()
  }
}
async function read() {
  if (busy) return
  busy = true
  try {
    while (pending !== undefined) {
      const index = pending
      pending = undefined
      try {
        await paint(index)
      } catch (e) {
        await reader?.return(undefined).catch(() => {})
        reader = undefined
        if (pending === undefined)
          self.postMessage({ index, error: e instanceof Error ? e.message : String(e) })
      }
    }
  } finally {
    busy = false
  }
}
self.onmessage = ({ data }: { data: Inspection | number }) => {
  if (typeof data === 'number') {
    pending = data
    void read()
    return
  }
  config = data
  bank.files = data.files
  const surface = (size: number) =>
    new OffscreenCanvas(...fitAspect(data.p.ratio, size)).getContext('2d', { alpha: false })!
  ctx = surface(data.size)
  preview = surface(Math.min(540, data.size))
}
