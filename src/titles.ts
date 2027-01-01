import { isText } from './tracks.ts'
import type { Clip, Project } from './model.ts'
export type TitleStyle = {
  color: string
  box: string
  opacity: number
  outline: number
  weight: 'normal' | 'bold'
  align: 'left' | 'center' | 'right'
  face: 'sans' | 'serif' | 'mono'
}
export const classic: TitleStyle = {
  color: '#ffffff',
  box: '#111319',
  opacity: 0,
  outline: 10.5,
  weight: 'bold',
  align: 'center',
  face: 'sans',
}
export const themes: Record<string, TitleStyle> = {
  기본: classic,
  필름: { ...classic, color: '#ffefb6', weight: 'normal', face: 'serif', outline: 4 },
  인터뷰: { ...classic, opacity: 80, outline: 0 },
  강조: { ...classic, color: '#ffdf48', outline: 18 },
  라벨: { ...classic, color: '#102721', box: '#80ebd0', opacity: 100, outline: 0, align: 'left' },
  기록: { ...classic, face: 'mono', box: '#000000', opacity: 60, outline: 0, weight: 'normal' },
}
export type TitleEdit = { type: 'captionStyle'; id: string; patch: Partial<TitleStyle>; all?: boolean }
export function checkStyle(c: Clip) {
  const s = c.style
  if (s === undefined) return
  if (
    !s ||
    !isText(c.lane) ||
    !/^#[a-f\d]{6}$/i.test(s.color) ||
    !/^#[a-f\d]{6}$/i.test(s.box) ||
    !Number.isFinite(s.opacity) ||
    s.opacity < 0 ||
    s.opacity > 100 ||
    !Number.isFinite(s.outline) ||
    s.outline < 0 ||
    s.outline > 25 ||
    !['normal', 'bold'].includes(s.weight) ||
    !['left', 'center', 'right'].includes(s.align) ||
    !['sans', 'serif', 'mono'].includes(s.face)
  )
    throw Error('자막 스타일 값이 올바르지 않습니다.')
}
export function styleClips(p: Project, target: Clip, a: TitleEdit) {
  if (!isText(target.lane)) throw Error('자막을 선택하세요.')
  const style = { ...classic, ...target.style, ...a.patch }
  return p.clips.map((c) =>
    c.id === target.id || (a.all && c.lane === target.lane) ? { ...c, size: target.size, style } : c,
  )
}
type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
export function titlePaint(ctx: Context, c: Clip, w: number, h: number) {
  const s = c.style ?? classic,
    size = (c.size * Math.min(w, h)) / 1080
  const face =
    s.face === 'sans'
      ? '"Apple SD Gothic Neo", "Malgun Gothic", sans-serif'
      : s.face === 'serif'
        ? '"AppleMyungjo", "Batang", serif'
        : 'ui-monospace,monospace'
  ctx.font = s.weight + ' ' + size + 'px ' + face
  ctx.textAlign = s.align
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  ctx.lineWidth = (size * s.outline) / 100
  ctx.strokeStyle = 'rgba(0,0,0,0.78)'
  const lines = c.text.split('\n')
  const widths = lines.map((line) => Math.min(w * 0.94, ctx.measureText(line).width))
  const block = Math.max(0, ...widths)
  const x = s.align === 'center' ? 0 : s.align === 'left' ? -block / 2 : block / 2
  if (s.opacity > 0) {
    ctx.save()
    ctx.fillStyle = s.box
    ctx.globalAlpha *= s.opacity / 100
    const width = block + size * 0.65,
      height = size * (lines.length * 1.25 + 0.12)
    ctx.beginPath()
    ctx.roundRect(-width / 2, -height / 2, width, height, size * 0.13)
    ctx.fill()
    ctx.restore()
  }
  ctx.fillStyle = s.color
  lines.forEach((line, i) => {
    const y = (i - (lines.length - 1) / 2) * size * 1.25
    if (s.outline > 0) ctx.strokeText(line, x, y, w * 0.94)
    ctx.fillText(line, x, y, w * 0.94)
  })
}
