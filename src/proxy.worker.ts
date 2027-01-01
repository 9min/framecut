import { Output, CanvasSource, canEncodeVideo, StreamTarget, Mp4OutputFormat } from 'mediabunny'
import { Bank } from './media.ts'
import { FPS, type Asset } from './model.ts'

function* times(n: number, origin: number) {
  for (let i = 0; i < n; i++) yield origin + i / FPS + 0.00001
}

self.onmessage = async ({
  data,
}: {
  data: { asset: Asset; original?: Blob; handle: FileSystemFileHandle }
}) => {
  const { asset, original, handle } = data
  const bank = new Bank()
  if (original) bank.files[asset.id] = original
  try {
    const scale = Math.min(1, 960 / Math.max(asset.width, asset.height))
    const [width, height] = [asset.width, asset.height].map((x) =>
      Math.max(2, Math.round((x * scale) / 2) * 2),
    )
    const bitrate = 2300000
    if (!(await canEncodeVideo('avc', { width, height, bitrate })))
      throw Error('H.264 인코더가 없어 프록시를 만들 수 없습니다.')
    const src = await bank.get(asset)
    const canvas = new OffscreenCanvas(width, height)
    const ctx = canvas.getContext('2d', { alpha: false })!
    const video = new CanvasSource(canvas, { codec: 'avc', keyFrameInterval: 0.4, bitrate })
    const sink = await handle.createWritable()
    const out = new Output({
      format: new Mp4OutputFormat(),
      target: new StreamTarget(sink, { chunked: true, chunkSize: 2097152 }),
    })
    out.addVideoTrack(video, { frameRate: FPS })
    await out.start()
    let i = 0
    try {
      for await (const sample of src.video!.samplesAtTimestamps(times(asset.frames, src.origin))) {
        if (!sample) throw Error('원본 프레임을 읽을 수 없습니다.')
        try {
          sample.draw(ctx, 0, 0, width, height)
        } finally {
          sample.close()
        }
        await video.add(i / FPS, 1 / FPS)
        if (++i % 15 === 0) self.postMessage({ progress: i / asset.frames })
      }
      if (i !== asset.frames) throw Error('원본과 프록시 길이가 일치하지 않습니다.')
      video.close()
      await out.finalize()
    } catch (e) {
      await out.cancel().catch(() => {})
      throw e
    }
    self.postMessage({ done: true })
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : String(e) })
  } finally {
    bank.dispose()
  }
}
