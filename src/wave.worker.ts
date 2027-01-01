import { Bank } from './media.ts'
import { FPS, type Asset } from './model.ts'
// Peak envelopes are an optional display cache. Decode each audio source independently of the viewer.
self.onmessage = async ({ data }: { data: { asset: Asset; file: Blob } }) => {
  const { asset, file } = data
  const bank = new Bank()
  try {
    bank.files[asset.id] = file
    const src = await bank.get(asset)
    if (!src.audio) {
      self.postMessage({ id: asset.id })
      return
    }
    const count = Math.min(45000, Math.max(800, asset.frames * 2))
    const peaks = new Uint8Array(count)
    for await (const s of src.audio.samples()) {
      try {
        const rate = (count * FPS) / asset.frames
        const channels = Math.min(2, s.numberOfChannels)
        const samples = new Float32Array(s.numberOfFrames)
        for (let ch = 0; ch < channels; ch++) {
          s.copyTo(samples, { format: 'f32-planar', planeIndex: ch })
          for (let i = 0; i < samples.length; i += 4) {
            const bucket = Math.floor((s.timestamp - src.origin + i / s.sampleRate) * rate)
            if (bucket >= 0 && bucket < count)
              peaks[bucket] = Math.min(255, Math.max(peaks[bucket], Math.round(Math.abs(samples[i]) * 255)))
          }
        }
      } finally {
        s.close()
      }
    }
    self.postMessage({ id: asset.id, peaks }, { transfer: [peaks.buffer] })
  } catch {
    self.postMessage({ id: asset.id })
  } finally {
    bank.dispose()
  }
}
