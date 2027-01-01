import { useEffect, useState } from 'react'
import { deferred } from './deferred.tsx'
import type { Transport } from './commands.ts'
import type { Monitor } from './playback.ts'

export type CompareControl = Extract<Transport, { type: 'comparison' }>
export type Reference = {
  key: string
  image: HTMLCanvasElement
  frame: number
  half: boolean
  layout: 'vertical' | 'horizontal' | 'side'
  position: number
  swap: boolean
}
export const ReferenceView = deferred(
  () => import('./reference-view.tsx').then((m) => m.ReferenceView),
  (state, retry, props) =>
    state === 'failed' ? (
      <div className="empty-stage">
        <button className="secondary" onClick={retry}>
          비교 다시 열기
        </button>
        <button onClick={() => props.change({ type: 'comparison', action: 'close' })}>비교 닫기</button>
      </div>
    ) : null,
)
export function useReference(
  engine: Monitor,
  key: string,
  exitTransform: () => void,
  message: (error: unknown) => void,
) {
  const [saved, save] = useState<Reference>()
  const value = saved?.key === key ? saved : undefined
  useEffect(() => {
    if (saved && saved.key !== key) save(undefined)
  }, [key, saved])
  function control(command: CompareControl) {
    if (command.action === 'close') {
      save(undefined)
      return
    }
    let next = value
    if (command.action === 'capture') {
      const source = engine.canvas
      const frame = Number(source?.dataset.frame)
      if (!source || !key || !Number.isSafeInteger(frame) || frame < 0)
        throw Error('미리보기 화면이 준비되면 다시 시도하세요.')
      // Copy the composited preview exactly once. Playback, scopes and all
      // export paths continue reading the original canvas or project.
      const image = document.createElement('canvas')
      image.width = source.width
      image.height = source.height
      const ctx = image.getContext('2d', { alpha: false })
      if (!ctx) throw Error('기준 화면을 만들 수 없습니다.')
      ctx.drawImage(source, 0, 0)
      next = {
        key,
        image,
        frame,
        half: !!source.dataset.half,
        layout: value?.layout ?? 'vertical',
        position: value?.position ?? 50,
        swap: value?.swap ?? false,
      }
      exitTransform()
    }
    if (!next) throw Error('비교할 화면을 먼저 고정하세요.')
    save({
      ...next,
      layout: command.layout ?? next.layout,
      position: command.position ?? next.position,
      swap: command.swap ?? next.swap,
    })
  }
  function change(c: CompareControl) {
    try {
      control(c)
    } catch (e) {
      message(e)
    }
  }
  const close = () => save(undefined)
  const toggle = () => (value ? close() : change({ type: 'comparison', action: 'capture' }))
  const report = () =>
    value
      ? {
          frame: value.frame,
          half: value.half,
          width: value.image.width,
          height: value.image.height,
          layout: value.layout,
          position: value.position,
          swap: value.swap,
        }
      : null
  return { value, toggle, control, change, close, report }
}
