import type { Asset } from './model.ts'
import { inspect } from './inspect-file.ts'
type Progress = (index: number) => void
type Result = { asset: Asset; index: number } | { error: string } | { unsupported: true }

export async function probe(list: File[], progress: Progress, signal: AbortSignal): Promise<Asset[]> {
  if (!list.length) return []
  signal.throwIfAborted()
  // A single short-lived worker owns the decoders for a whole batch. The
  // message order can differ from the file order, but clip placement cannot.
  if (typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined') {
    let worker: Worker | undefined
    try {
      worker = new Worker(new URL('./probe.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      // Browser policies can restrict module workers while still allowing playback.
    }
    if (worker) {
      const w = worker
      let abort!: () => void
      try {
        const batch = await new Promise<Asset[] | undefined>((resolve, reject) => {
          const assets: Asset[] = []
          let ready = 0
          abort = () => reject(signal.reason)
          signal.addEventListener('abort', abort, { once: true })
          w.onerror = (e) => {
            e.preventDefault()
            resolve(undefined)
          }
          w.onmessageerror = () => reject(Error('가져오기 결과를 읽을 수 없습니다.'))
          w.onmessage = ({ data }: { data: Result }) => {
            if ('unsupported' in data) return resolve(undefined)
            if ('error' in data) return reject(Error(data.error))
            assets[data.index] = data.asset
            if (++ready === list.length) resolve(assets)
            else progress(ready)
          }
          progress(0)
          w.postMessage({ list })
        })
        if (batch) return batch
      } finally {
        signal.removeEventListener('abort', abort)
        w.terminate()
      }
    }
  }
  const assets: Asset[] = []
  for (const file of list) {
    signal.throwIfAborted()
    progress(assets.length)
    assets.push(await inspect(file))
  }
  signal.throwIfAborted()
  return assets
}
