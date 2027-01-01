import type { Asset } from './model.ts'
type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
export type Drawable = {
  displayWidth: number
  displayHeight: number
  draw: (ctx: Context, x: number, y: number, width: number, height: number) => void
  close: () => void
}

type Entry = { ready: Promise<ImageBitmap>; uses: number; bytes: number }
export class ImageCache {
  private items = new Map<string, Entry>()
  async get(asset: Asset, blob: Blob): Promise<Drawable> {
    if (!blob) throw Error('이미지 원본을 찾을 수 없습니다.')
    let item = this.items.get(asset.id)
    if (item) this.items.delete(asset.id)
    else item = { ready: createImageBitmap(blob), uses: 0, bytes: asset.width * asset.height * 4 }
    const entry = item
    this.items.set(asset.id, entry)
    entry.uses++
    let image: ImageBitmap
    try {
      image = await entry.ready
    } catch (e) {
      this.items.delete(asset.id)
      throw e
    }
    return {
      displayWidth: image.width,
      displayHeight: image.height,
      draw: (ctx, x, y, w, h) => ctx.drawImage(image, x, y, w, h),
      close: () => {
        entry.uses--
        this.evict()
      },
    }
  }
  evict(cap = 96 * 1024 * 1024) {
    let bytes = 0
    for (const it of this.items.values()) bytes += it.bytes
    for (const [id, it] of this.items) {
      if (bytes <= cap) break
      if (it.uses) continue
      bytes -= it.bytes
      this.items.delete(id)
      void it.ready.then(
        (image) => image.close(),
        () => {},
      )
    }
  }
}
