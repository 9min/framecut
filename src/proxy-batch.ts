import type { Asset } from './model.ts'

type CreateProxy = (asset: Asset, signal: AbortSignal, report: (fraction: number) => void) => Promise<void>
export type BatchState = {
  running: boolean
  assets: Asset[]
  index: number
  fraction: number
  overall: number
  completed: string[]
  errors: Record<string, string>
}
function empty(): BatchState {
  return { running: false, assets: [], index: 0, fraction: 0, overall: 0, completed: [], errors: {} }
}

// One decoder and encoder at a time. The tiny progress components subscribe
// to every update, while the editor shell only cares about job boundaries.
export class ProxyBatch {
  private current = empty()
  private work?: AbortController
  private listeners = new Set<() => void>()
  subscribe = (notify: () => void) => {
    this.listeners.add(notify)
    return () => {
      this.listeners.delete(notify)
    }
  }
  read = () => this.current
  stage = () => (this.current.running ? this.current.assets[this.current.index].id : '')
  private publish(next: Partial<BatchState>) {
    this.current = { ...this.current, ...next }
    for (const listener of this.listeners) listener()
  }
  cancel = () => {
    const ctrl = this.work
    if (!ctrl) return
    this.work = undefined
    ctrl.abort()
    this.publish({ running: false })
  }
  async run(selection: Asset[], encode: CreateProxy) {
    if (this.work || !selection.length) return
    const ctrl = (this.work = new AbortController())
    const assets = [...new Map(selection.map((a) => [a.id, a])).values()]
    const total = assets.reduce((sum, a) => sum + a.frames, 0) || 1
    let frames = 0
    this.publish({ ...empty(), running: true, assets })
    for (const [index, asset] of assets.entries()) {
      if (ctrl.signal.aborted) return
      this.publish({ index, fraction: 0, overall: frames / total })
      try {
        await encode(asset, ctrl.signal, (value) => {
          if (
            ctrl.signal.aborted ||
            this.work !== ctrl ||
            index !== this.current.index ||
            !Number.isFinite(value)
          )
            return
          const fraction = Math.min(1, Math.max(this.current.fraction, value))
          this.publish({ fraction, overall: (frames + asset.frames * fraction) / total })
        })
        if (ctrl.signal.aborted) return
        this.publish({ completed: [...this.current.completed, asset.id] })
      } catch (e) {
        if (ctrl.signal.aborted) return
        this.publish({
          errors: { ...this.current.errors, [asset.id]: e instanceof Error ? e.message : '프록시 생성 실패' },
        })
      }
      frames += asset.frames
    }
    if (ctrl.signal.aborted) return
    this.work = undefined
    this.publish({ running: false, overall: 1 })
    return this.current
  }
}
