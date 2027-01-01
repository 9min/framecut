import type { AudioSampleSink } from 'mediabunny'
import { SR, SPF, type Clip } from './model.ts'
import { sourceTime } from './retime.ts'
import { fadeLevel } from './fades.ts'

// One short, ascending read per output block, including reverse. The normal 1x path stays streaming.
export async function timedAudio(
  c: Clip,
  sink: AudioSampleSink,
  origin: number,
  from: number,
  end: number,
  out: Float32Array,
  gain: [number, number],
) {
  const first = Math.max(from, c.start),
    last = Math.min(end, c.start + c.len)
  const a = c.offset + first - c.start,
    b = a + last - first
  const lo = Math.min(sourceTime(c, a), sourceTime(c, b)),
    hi = Math.max(sourceTime(c, a), sourceTime(c, b))
  const begin = Math.floor(lo * SPF),
    length = Math.ceil(hi * SPF) - begin + 3
  const pcm = new Float32Array(length * 2)
  for await (const s of sink.samples(
    Math.max(0, origin + begin / SR - 0.05),
    origin + (begin + length) / SR,
  )) {
    try {
      const pos = Math.round((s.timestamp - origin) * SR) - begin
      const arr = new Float32Array(s.numberOfFrames)
      const last = Math.min(length, pos + Math.round((s.numberOfFrames * SR) / s.sampleRate))
      for (let ch = 0; ch < 2; ch++) {
        s.copyTo(arr, { format: 'f32-planar', planeIndex: Math.min(ch, s.numberOfChannels - 1) })
        for (let i = Math.max(0, pos); i < last; i++) {
          const x = ((i - pos) * s.sampleRate) / SR,
            j = Math.min(arr.length - 1, Math.floor(x))
          pcm[i * 2 + ch] = arr[j] + (arr[Math.min(j + 1, arr.length - 1)] - arr[j]) * (x - j)
        }
      }
    } finally {
      s.close()
    }
  }
  const reverse = c.clock!.reverse
  for (let i = 0; i < (last - first) * SPF; i++) {
    const t = a + i / SPF
    const x = Math.max(0, sourceTime(c, t) * SPF - begin - (reverse ? 1 : 0)),
      j = Math.floor(x)
    const level = c.volume || c.fadeIn || c.fadeOut ? fadeLevel(c, t) : 1
    for (let ch = 0; ch < 2; ch++) {
      const v = pcm[j * 2 + ch]
      out[((first - from) * SPF + i) * 2 + ch] +=
        gain[ch] * level * (v + (pcm[(j + 1) * 2 + ch] - v) * (x - j))
    }
  }
}
