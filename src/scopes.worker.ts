import { measureScope, paintScope } from './scopes.ts'
import type { ScopeRequest, ScopeResult } from './scope-types.ts'
let surface: OffscreenCanvas | undefined
self.onmessage = ({ data: { mode, image, frame, half } }: MessageEvent<ScopeRequest>) => {
  const { width: w, height: h } = image
  if (!surface || surface.width !== w || surface.height !== h) surface = new OffscreenCanvas(w, h)
  const ctx = surface.getContext('2d', { willReadFrequently: true, alpha: false })!
  try {
    ctx.drawImage(image, 0, 0)
  } finally {
    image.close()
  }
  const { width, counts, stats } = measureScope(mode, ctx.getImageData(0, 0, w, h).data, w)
  const pixels = paintScope(mode, counts, width)
  const message: ScopeResult = { reading: { ...stats, mode, frame, half }, pixels, width }
  self.postMessage(message, { transfer: [pixels.buffer] })
}
