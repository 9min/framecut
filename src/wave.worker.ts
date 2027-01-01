import { Bank } from './media.ts'
import { FPS, type Asset } from './model.ts'
// Peak envelopes are an optional display cache. Decode each audio source independently of the viewer.
self.onmessage = async ({ data }: { data: { asset: Asset; file?: Blob } }) => {
  const { asset, file } = data
  const bank = new Bank()
  try {
    if (file) bank.files[asset.id] = file
    const src = await bank.get(asset)
    if (!src.audio) {
      self.postMessage({ id: asset.id })
      return
    }
    const count = Math.min(45000, Math.max(800, asset.frames * 2))
    const rate = (count * FPS) / asset.frames
    const stereo = new Uint8Array(count)
    let split: { left: Uint8Array; right: Uint8Array; mono: Uint8Array } | undefined
    let left = new Float32Array(0),
      right = new Float32Array(0)
    const peak = (v: number) => Math.min(255, Math.round(Math.abs(v) * 255))
    for await (const s of src.audio.samples()) {
      try {
        const n = s.numberOfFrames
        const two = s.numberOfChannels > 1
        if (left.length < n) left = new Float32Array(n)
        s.copyTo(left, { format: 'f32-planar', planeIndex: 0 })
        if (two) {
          split ??= { left: new Uint8Array(count), right: new Uint8Array(count), mono: new Uint8Array(count) }
          if (right.length < n) right = new Float32Array(n)
          s.copyTo(right, { format: 'f32-planar', planeIndex: 1 })
        }
        for (let i = 0; i < n; i += 4) {
          const bucket = Math.floor((s.timestamp - src.origin + i / s.sampleRate) * rate)
          if (bucket < 0 || bucket >= count) continue
          const a = peak(left[i])
          if (two && split) {
            const b = peak(right[i])
            split.left[bucket] = Math.max(split.left[bucket], a)
            split.right[bucket] = Math.max(split.right[bucket], b)
            split.mono[bucket] = Math.max(split.mono[bucket], peak((left[i] + right[i]) * 0.5))
            stereo[bucket] = Math.max(stereo[bucket], a, b)
          } else stereo[bucket] = Math.max(stereo[bucket], a)
        }
      } finally {
        s.close()
      }
    }
    const peaks = { stereo, ...split }
    self.postMessage({ id: asset.id, peaks }, { transfer: Object.values(peaks).map((x) => x.buffer) })
  } catch {
    self.postMessage({ id: asset.id })
  } finally {
    bank.dispose()
  }
}
