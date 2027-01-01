import { ramp } from './gradient.ts'
import { maskOutline } from './color-pipeline.ts'
import type { Grade } from './grade.ts'

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
type Mask = { image: OffscreenCanvas; x: number; y: number }

// Rasterize in local clip coordinates. A pan, roll or tracked position only
// moves the cached alpha mask. Never blur the footage or read its pixels back.
export class SoftMask {
  private outlines = new WeakMap<NonNullable<Grade['polygon']>, number>()
  private serial = 0
  private masks = new Map<string, Mask>()
  private surface = new OffscreenCanvas(1, 1)
  private context = this.surface.getContext('2d')!
  begin(ctx: Context) {
    const { width, height } = ctx.canvas
    if (this.surface.width !== width || this.surface.height !== height) {
      this.surface.width = width
      this.surface.height = height
    }
    const out = this.context
    out.clearRect(0, 0, width, height)
    out.save()
    out.setTransform(ctx.getTransform())
    return out
  }
  private raster(g: Grade, w: number, h: number, combined: boolean) {
    const r = g.crop
    // Immutable polygon paths share the cached raster across motion frames.
    if (g.polygon && !this.outlines.has(g.polygon)) this.outlines.set(g.polygon, ++this.serial)
    const key = [
      w,
      h,
      g.feather,
      g.matte,
      g.polygon && this.outlines.get(g.polygon),
      r?.left,
      r?.top,
      r?.right,
      r?.bottom,
      combined && g.invertMask,
      ...(combined && g.gradient
        ? [
            g.gradient.kind,
            g.gradient.x1,
            g.gradient.y1,
            g.gradient.x2,
            g.gradient.y2,
            g.gradient.hold,
            g.gradient.reverse,
          ]
        : []),
    ].join('/')
    const hit = this.masks.get(key)
    if (hit) {
      this.masks.delete(key)
      this.masks.set(key, hit)
      return hit
    }
    // At four sigma the remaining contribution is below an 8-bit alpha step.
    const sigma = (Math.min(w, h) * g.feather!) / 1080
    const scale = Math.min(1024 / Math.max(w, h), Math.max(1, 1 / sigma))
    const pad = Math.ceil(4 * sigma * scale) + 2
    const image = new OffscreenCanvas(Math.ceil(w * scale) + 2 * pad, Math.ceil(h * scale) + 2 * pad)
    const mask = image.getContext('2d')!
    mask.translate(image.width / 2, image.height / 2)
    maskOutline(mask, g, w * scale, h * scale)
    mask.filter = 'blur(' + sigma * scale + 'px)'
    mask.fill()
    if (combined && g.gradient) {
      mask.filter = 'none'
      mask.globalCompositeOperation = g.invertMask ? 'source-out' : 'source-in'
      ramp(mask, g.gradient, w * scale, h * scale, 300 / Math.min(w * scale, h * scale))
    }
    const entry = { image, x: image.width / scale, y: image.height / scale }
    if (this.masks.size >= 4) this.masks.delete(this.masks.keys().next().value!)
    this.masks.set(key, entry)
    return entry
  }
  finish(ctx: Context, g: Grade, w: number, h: number) {
    const out = this.context
    out.restore()
    out.save()
    const transform = ctx.getTransform()
    out.setTransform(transform)
    const { a, b, c, d, e, f } = transform
    const t = g.gradient
    // Cropping the precomposed texture has different edge coverage on
    // fractional or rotated bounds. Resolve those ramps in output space.
    const combined = !!(
      g.feather &&
      t &&
      !t.keys &&
      b === 0 &&
      c === 0 &&
      Number.isInteger(e - (a * w) / 2) &&
      Number.isInteger(f - (d * h) / 2) &&
      Number.isInteger(w * a) &&
      Number.isInteger(h * d) &&
      // A short transition loses precision at the reduced mask resolution.
      (Math.min(w, h) *
        Math.min(1, 1024 / Math.max(w, h)) *
        Math.hypot(t.x2 - t.x1, t.y2 - t.y1) *
        (100 - t.hold)) /
        10000 >=
        128
    )
    out.globalCompositeOperation = !combined && g.invertMask ? 'destination-out' : 'destination-in'
    if (g.feather) {
      const { image, x, y } = this.raster(g, w, h, combined)
      if (combined) {
        const sw = (image.width * w) / x,
          sh = (image.height * h) / y
        out.drawImage(image, (image.width - sw) / 2, (image.height - sh) / 2, sw, sh, -w / 2, -h / 2, w, h)
      } else out.drawImage(image, -x / 2, -y / 2, x, y)
    } else if (!g.gradient || g.invertMask || g.crop || g.polygon || (g.matte && g.matte !== 'none')) {
      maskOutline(out, g, w, h)
      out.fill()
    }
    if (!combined && g.gradient) {
      out.globalCompositeOperation = 'destination-in'
      ramp(out, g.gradient, w, h)
    }
    out.restore()
    ctx.resetTransform()
    ctx.drawImage(this.surface, 0, 0)
  }
}
