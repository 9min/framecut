import { FPS, id, type Asset } from './model.ts'
type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
export type Drawable = {
  displayWidth: number
  displayHeight: number
  draw: (ctx: Context, x: number, y: number, width: number, height: number) => void
  close: () => void
}

export async function inspectStill(file: File): Promise<Asset> {
  const image = await createImageBitmap(file)
  try {
    if (image.width * image.height > 40000000) throw Error('이미지는 4천만 화소까지 지원합니다.')
    const poster = document.createElement('canvas')
    poster.width = 256
    poster.height = 144
    const ctx = poster.getContext('2d')!
    const ratio = Math.min(256 / image.width, 144 / image.height)
    const w = image.width * ratio,
      h = image.height * ratio
    ctx.drawImage(image, (256 - w) / 2, (144 - h) / 2, w, h)
    const mini = poster.toDataURL('image/webp', 0.86)
    return {
      id: id(),
      kind: 'image',
      name: file.name,
      frames: 5 * FPS,
      width: image.width,
      height: image.height,
      hasSound: false,
      poster: mini,
      strip: mini,
    }
  } finally {
    image.close()
  }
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
