import { readInfo } from './media-info.ts'
import { thumbnail, encodeThumb } from './thumbnails.ts'
import { id, FPS } from './primitives.ts'
import type { Asset } from './model.ts'
async function inspectStill(file: File): Promise<Asset> {
  const image = await createImageBitmap(file)
  try {
    if (image.width * image.height > 40000000) throw Error('이미지는 4천만 화소까지 지원합니다.')
    const poster = thumbnail(256, 144)
    const ctx = poster.getContext('2d')!
    const ratio = Math.min(256 / image.width, 144 / image.height)
    const w = image.width * ratio,
      h = image.height * ratio
    ctx.drawImage(image, (256 - w) / 2, (144 - h) / 2, w, h)
    const mini = await encodeThumb(poster, 'image/webp', 0.86)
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

// Retain a small comparison key for relinking, never a local path. Read at
// most three 16 KiB spans in parallel with the worker's metadata inspection.
export async function sourceTag(file: Blob) {
  const size = file.size
  const chunk = 16 * 1024
  const mid = Math.floor((size - chunk) / 2)
  const data =
    size <= 3 * chunk
      ? file
      : new Blob([file.slice(0, chunk), file.slice(mid, mid + chunk), file.slice(-chunk)])
  const digest = await crypto.subtle.digest('SHA-256', await data.arrayBuffer())
  return (
    'v1-' + size + '-' + Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('')
  )
}

export async function inspect(file: File): Promise<Asset> {
  const tag = sourceTag(file).catch(() => undefined)
  const asset = await readAsset(file)
  asset.sourceTag = await tag
  return asset
}

async function readAsset(file: File): Promise<Asset> {
  if (/^image\/(png|jpeg|webp)$/i.test(file.type) || /\.(png|jpe?g|webp)$/i.test(file.name))
    return inspectStill(file)
  const { ALL_FORMATS, BlobSource, CanvasSink, Input } = await import('./codecs.ts')
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
  try {
    const [v, a] = await Promise.all([input.getPrimaryVideoTrack(), input.getPrimaryAudioTrack()])
    if (!v && !a) throw Error('영상 또는 오디오 트랙이 없습니다.')
    if ((v && !(await v.canDecode())) || (a && !(await a.canDecode())))
      throw Error('이 브라우저에서 코덱을 지원하지 않습니다.')
    const primary = (v || a)!
    const origin = Math.max(0, await primary.getFirstTimestamp())
    const seconds = (await primary.computeDuration()) - origin
    if (!Number.isFinite(seconds) || seconds <= 0) throw Error('재생 시간을 알 수 없습니다.')
    const info = readInfo(file.size, seconds, v, a)
    const asset: Asset = {
      id: id(),
      name: file.name,
      kind: v ? 'video' : 'audio',
      frames: Math.max(1, Math.round(seconds * FPS)),
      width: v ? await v.getDisplayWidth() : 0,
      height: v ? await v.getDisplayHeight() : 0,
      hasSound: !!a,
      poster: '',
      strip: '',
    }
    if (v) {
      const sink = new CanvasSink(v, { width: 256, height: 144, fit: 'cover', poolSize: 1 })
      const thumb = thumbnail(8 * 144, 81)
      const ctx = thumb.getContext('2d')!
      let i = 0
      for await (const pic of sink.canvasesAtTimestamps(
        Array.from({ length: 8 }, (_, i) => origin + (seconds * (i + 0.1)) / 8),
      )) {
        if (pic) {
          ctx.drawImage(pic.canvas, i * 144, 0, 144, 81)
          if (!i) {
            const poster = thumbnail(256, 144)
            poster.getContext('2d')!.drawImage(pic.canvas, 0, 0)
            asset.poster = await encodeThumb(poster, 'image/jpeg', 0.84)
          }
        }
        i++
      }
      asset.strip = await encodeThumb(thumb, 'image/jpeg', 0.77)
    }
    asset.info = await info
    // Peak envelopes are built on demand in wave.worker when a clip is placed.
    return asset
  } finally {
    input.dispose()
  }
}
