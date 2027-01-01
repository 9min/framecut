import { isAudio as isAudioTrack } from './tracks.ts'
import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { at, clamp, type Project, type Clip } from './model.ts'
import { pose } from './motion.ts'
import { Move } from 'lucide-react'
import { GradientHandles } from './gradient-handles.tsx'
import type { Gradient } from './gradient.ts'
import type { Monitor } from './playback.ts'

type Drag = {
  pointer: number
  id: string
  x: number
  y: number
  startX: number
  startY: number
  scale: number
  distance: number
  patch: Partial<Clip>
  resize: boolean
}
type Props = {
  engine: Monitor
  project: Project
  head: number
  selection?: Clip
  enabled: boolean
  guides: boolean
  patch: (c: Partial<Clip>, transient?: boolean) => void
  source?: Clip
  gradient: (g: Gradient, preview: boolean) => void
  clear: () => void
}
export function Overlay({
  engine,
  project,
  head,
  selection: c,
  enabled,
  guides,
  patch,
  clear,
  source,
  gradient,
}: Props) {
  const [box, place] = useState({ width: 0, height: 0, left: 0, top: 0 })
  const drag = useRef<Drag | undefined>(undefined)
  const [grabbing, set] = useState(false)
  const ratio = project.ratio
  useLayoutEffect(() => {
    const canvas = engine.canvas
    if (!canvas) return
    const measure = () => {
      const fit = Math.min(canvas.clientWidth / canvas.width, canvas.clientHeight / canvas.height)
      const w = canvas.width * fit,
        h = canvas.height * fit
      place({
        width: w,
        height: h,
        left: canvas.offsetLeft + (canvas.clientWidth - w) / 2,
        top: canvas.offsetTop + (canvas.clientHeight - h) / 2,
      })
    }
    const watch = new ResizeObserver(measure)
    watch.observe(canvas)
    measure()
    return () => watch.disconnect()
  }, [engine, ratio])
  const visible =
    enabled &&
    c &&
    !c.disabled &&
    at(c, head) &&
    !isAudioTrack(c.lane) &&
    !project.locks[c.lane] &&
    !project.muted[c.lane]
  const value = c ? pose(c, head) : undefined
  const src = c && project.assets.find((a) => a.id === (c.visual?.id || c.asset))
  const w = box.width,
    h = box.height
  const aspect = src ? src.width / src.height : 1
  const size = ((c?.size || 0) * Math.min(w, h)) / 1080
  const baseW =
    c?.sequence || c?.adjustment
      ? w
      : src
        ? Math.min(w, h * aspect)
        : Math.min(
            w * 0.94,
            Math.max(size, ...(c?.text || '').split('\n').map((line) => line.length * size * 0.95)),
          )
  const baseH =
    c?.sequence || c?.adjustment
      ? h
      : src
        ? Math.min(h, w / aspect)
        : size * 1.25 * (c?.text || '').split('\n').length
  function cancel() {
    if (!drag.current) return
    drag.current = undefined
    set(false)
    clear()
  }
  function begin(e: PointerEvent, resize = false) {
    if (!c || !value || e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    const el = e.currentTarget as HTMLElement
    const rect = (resize ? el.parentElement! : el).getBoundingClientRect()
    const x = rect.left + rect.width / 2,
      y = rect.top + rect.height / 2
    el.setPointerCapture(e.pointerId)
    drag.current = {
      pointer: e.pointerId,
      id: c.id,
      x: resize ? x : e.clientX,
      y: resize ? y : e.clientY,
      startX: value.x,
      startY: value.y,
      scale: value.scale,
      distance: Math.max(1, Math.hypot(e.clientX - x, e.clientY - y)),
      patch: {},
      resize,
    }
    set(true)
  }
  function move(e: PointerEvent) {
    const d = drag.current
    if (!d || d.id !== c?.id || e.pointerId !== d.pointer) return
    const dx = e.clientX - d.x,
      dy = e.clientY - d.y
    const pos = (x: number, n: number) =>
      (Math.abs(x) * n) / 100 <= 5 && !e.altKey ? 0 : clamp(Math.round(x * 10) / 10, -100, 100)
    d.patch = d.resize
      ? { scale: clamp(Math.round((d.scale * Math.hypot(dx, dy)) / d.distance), 1, 800) }
      : { x: pos(d.startX + (dx / w) * 100, w), y: pos(d.startY + (dy / h) * 100, h) }
    patch(d.patch, true)
  }
  function end(e: PointerEvent) {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    if (c?.id !== d.id) {
      cancel()
      return
    }
    drag.current = undefined
    set(false)
    patch(d.patch)
  }
  if (!w) return null
  return (
    <div className="program-overlay" style={box}>
      {guides && (
        <div className="safety" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </div>
      )}
      {visible && value && (
        <>
          {grabbing && value.x === 0 && <i className="y-axis" />}
          {grabbing && value.y === 0 && <i className="x-axis" />}
          <div
            className="program-box"
            style={{
              left: 50 + value.x + '%',
              top: 50 + value.y + '%',
              width: (baseW * value.scale) / 100,
              height: (baseH * value.scale) / 100,
              transform: 'translate(-50%,-50%) rotate(' + value.angle + 'deg)',
            }}
            onPointerDown={(e) => begin(e)}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={cancel}
            onLostPointerCapture={cancel}
          >
            {(!source?.grade?.gradient || grabbing) && (
              <span>
                <Move size={12} />
              </span>
            )}
            {['왼쪽 위', '오른쪽 위', '왼쪽 아래', '오른쪽 아래'].map((name, i) => (
              <button
                key={i}
                aria-label={name + ' 크기 핸들'}
                onPointerDown={(e) => begin(e, true)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                    e.preventDefault()
                    e.stopPropagation()
                    patch({ scale: clamp(value.scale + (e.key === 'ArrowUp' ? 1 : -1), 1, 800) })
                  }
                }}
              />
            ))}
          </div>
          {source?.grade?.gradient && c.grade?.gradient && source.id === c.id && !grabbing && (
            <GradientHandles
              key={c.id + ':' + head}
              source={source}
              head={head}
              asset={src}
              w={w}
              h={h}
              update={gradient}
              cancel={clear}
            />
          )}
          {grabbing && (
            <b className="drag-readout">
              X {value.x}　 Y {value.y}　 {value.scale}%
            </b>
          )}
        </>
      )}
    </div>
  )
}
