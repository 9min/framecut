import { validKeys, validGeometry, type GradientKey } from './gradient-keys.ts'
// Gradient coordinates use the local picture's width and height as 100%.
// The radial mask is an ellipse in picture space and a circle here.
export type Gradient = {
  kind: 'linear' | 'radial'
  x1: number
  y1: number
  x2: number
  y2: number
  hold: number
  reverse: boolean
  keys?: GradientKey[]
}
export const sky: Gradient = { kind: 'linear', x1: 50, y1: 12, x2: 50, y2: 65, hold: 0, reverse: false }
export const vignette: Gradient = { kind: 'radial', x1: 50, y1: 50, x2: 95, y2: 80, hold: 35, reverse: true }
export function validGradient(g: Gradient) {
  return (
    !!g &&
    typeof g === 'object' &&
    !Array.isArray(g) &&
    Object.keys(g).every((k) => k === 'keys' || Object.hasOwn(sky, k)) &&
    (g.kind === 'linear' || g.kind === 'radial') &&
    typeof g.reverse === 'boolean' &&
    validGeometry(g) &&
    validKeys(g.keys)
  )
}
export function gradientName(g: Gradient) {
  return (
    (g.kind === 'radial' ? '방사형' : '선형') +
    ' · ' +
    g.x1 +
    ',' +
    g.y1 +
    ' → ' +
    g.x2 +
    ',' +
    g.y2 +
    ' · 유지 ' +
    g.hold +
    '%' +
    (g.reverse ? ' · 반전' : '') +
    (g.keys ? ' · 키 ' + g.keys.length + '개' : '')
  )
}
type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
export function ramp(ctx: Context, g: Gradient, w: number, h: number, pad = 0) {
  ctx.save()
  ctx.translate(-w / 2, -h / 2)
  ctx.scale(w / 100, h / 100)
  const gradient =
    g.kind === 'linear'
      ? ctx.createLinearGradient(g.x1, g.y1, g.x2, g.y2)
      : ctx.createRadialGradient(g.x1, g.y1, 0, g.x1, g.y1, Math.hypot(g.x2 - g.x1, g.y2 - g.y1))
  gradient.addColorStop(g.hold / 100, g.reverse ? '#0000' : '#000')
  gradient.addColorStop(1, g.reverse ? '#000' : '#0000')
  ctx.fillStyle = gradient
  ctx.fillRect(-pad, -pad, 100 + pad * 2, 100 + pad * 2)
  ctx.restore()
}
