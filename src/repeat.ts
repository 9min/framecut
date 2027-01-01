import { FPS, SPF, type Project, type Range } from './model.ts'
import { frames, mix, type Frame, type Bank } from './media.ts'

// Queue positions increase monotonically. Only the decoder and viewer see
// sequence time wrapping around the half-open IN/OUT interval.
export const position = (index: number, span?: Range) =>
  span ? span.a + ((index - span.a) % (span.b - span.a)) : index

// The audio device keeps running. At the selected frame on its clock, translate
// the outgoing unwrapped index to a frame in the replacement queue.
export function handoff(boundary: number, epoch: number, previous?: Range, next?: Range) {
  const frame = position(boundary, previous)
  const from = next && (frame < next.a || frame >= next.b) ? next.a : frame
  const at = epoch + boundary / FPS
  const cycles = previous ? Math.floor((boundary - previous.a) / (previous.b - previous.a)) : 0
  return { boundary, from, at, epoch: epoch + (boundary - from) / FPS, cycles }
}

export async function* repeatedSound(p: Project, bank: Bank, from: number, span: Range) {
  let cursor = from
  const length = span.b - span.a
  for (;;) {
    const start = position(cursor, span)
    const cached = start === span.a && length <= 2 * FPS ? new Float32Array(length * SPF * 2) : undefined
    // Play the first pass of longer loops as a stream. Once the PCM is all
    // available use one looping Web Audio source instead of rescheduling it.
    const streamed = !cached || length > 12
    for await (const chunk of mix(p, bank, start, span.b)) {
      const offset = Math.round(chunk.timestamp * FPS) - start
      cached?.set(chunk.samples, offset * SPF * 2)
      if (streamed) yield { samples: chunk.samples, timestamp: (cursor + offset) / FPS }
    }
    if (cached) {
      yield { samples: cached, timestamp: (cursor + (streamed ? length : 0)) / FPS, cycle: length }
      return
    }
    cursor += span.b - start
  }
}

export async function* repeatedFrames(
  p: Project,
  bank: Bank,
  from: number,
  span: Range,
  canvas: HTMLCanvasElement | null,
  step = 1,
  read = frames,
): AsyncGenerator<Frame> {
  const length = span.b - span.a
  // Cache small loops at preview resolution so even one-frame loops need one
  // decoder pass. Never retain a decoder's hardware surfaces across rounds.
  const scratch =
    canvas && length <= 12 && canvas.width * canvas.height * 4 * (length / step) <= 48 * 1024 * 1024
      ? new OffscreenCanvas(canvas.width, canvas.height)
      : undefined
  const ctx = scratch?.getContext('2d', { alpha: false })
  const cache: ImageBitmap[] = []
  let cursor = from
  function picture(bitmap: ImageBitmap): Frame {
    const index = cursor
    cursor += step
    return { index, draw: (dest) => dest.drawImage(bitmap, 0, 0), close: () => {} }
  }
  try {
    for (;;) {
      const start = position(cursor, span)
      if (cache.length) {
        for (const bitmap of cache) yield picture(bitmap)
      } else {
        for await (const frame of read(p, bank, start, span.b, false, step)) {
          if (ctx && scratch && start === span.a) {
            try {
              frame.draw(ctx)
            } finally {
              frame.close()
            }
            const bitmap = scratch.transferToImageBitmap()
            cache.push(bitmap)
            yield picture(bitmap)
          } else {
            const index = cursor
            cursor += step
            yield { ...frame, index }
          }
        }
      }
    }
  } finally {
    for (const bitmap of cache) bitmap.close()
  }
}
