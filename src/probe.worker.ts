import { inspect } from './inspect.ts'

self.onmessage = async ({ data: { list } }: { data: { list: File[] } }) => {
  if (
    typeof OffscreenCanvas === 'undefined' ||
    typeof VideoDecoder === 'undefined' ||
    typeof AudioDecoder === 'undefined' ||
    typeof createImageBitmap === 'undefined' ||
    !OffscreenCanvas.prototype.convertToBlob
  ) {
    self.postMessage({ unsupported: true })
    return
  }
  let next = 0
  async function run() {
    while (next < list.length) {
      const index = next++
      const file = list[index]
      try {
        const asset = await inspect(file)
        self.postMessage({ asset, index })
      } catch (err) {
        next = list.length
        self.postMessage({
          error: file.name + ' · ' + (err instanceof Error ? err.message : '원본을 열 수 없습니다.'),
        })
        return
      }
    }
  }
  // Bound concurrent decoder memory even on a many-core machine.
  const cores = navigator.hardwareConcurrency || 1
  const count = cores >= 6 ? 2 : 1
  await Promise.all(Array.from({ length: count }, run))
}
