import { sourcePlanes, downmixStereo, type ChannelMode } from './audio-channels.ts'
import type { AudioSampleSink } from 'mediabunny'
import { SR, SPF, type Clip } from './model.ts'
import { stretchRange, stretch } from './stretch.ts'
import { sourceTime } from './retime.ts'

export type PitchBuffer = { start: number; samples: Float32Array }
// A single ascending PCM read works for reverse playback too.
export async function timedAudio(
  c: Clip,
  sink: AudioSampleSink,
  origin: number,
  from: number,
  end: number,
  out: Float32Array,
  gain: [number, number],
  cache: Map<string, PitchBuffer>,
  envelope?: Float64Array,
) {
  const first = Math.max(from, c.start),
    last = Math.min(end, c.start + c.len)
  const a = c.offset + first - c.start,
    b = a + last - first
  if (c.clock!.preservePitch && (c.clock!.from !== 100 || c.clock!.to !== 100)) {
    for (let pos = a * SPF; pos < b * SPF;) {
      const start = Math.floor(pos / SR) * SR
      let entry = cache.get(c.id)
      if (entry?.start !== start) {
        const range = stretchRange(c, start)
        const data = await readPcm(sink, origin, range.begin, range.end - range.begin, c.audioChannels)
        entry = { start, samples: stretch(range, data) }
        cache.set(c.id, entry)
      }
      const pcm = entry.samples
      const end = Math.min(b * SPF, start + pcm.length / 2)
      for (; pos < end; pos++) {
        const index = ((first - from) * SPF + pos - a * SPF) * 2
        const level = envelope ? envelope[index / 2] : 1
        out[index] += pcm[(pos - start) * 2] * gain[0] * level
        out[index + 1] += pcm[(pos - start) * 2 + 1] * gain[1] * level
      }
    }
    return
  }
  const lo = Math.min(sourceTime(c, a), sourceTime(c, b)),
    hi = Math.max(sourceTime(c, a), sourceTime(c, b))
  const begin = Math.floor(lo * SPF),
    length = Math.ceil(hi * SPF) - begin + 3
  const pcm = await readPcm(sink, origin, begin, length, c.audioChannels)
  const reverse = c.clock!.reverse
  for (let i = 0; i < (last - first) * SPF; i++) {
    const t = a + i / SPF
    const x = Math.max(0, sourceTime(c, t) * SPF - begin - (reverse ? 1 : 0)),
      j = Math.floor(x)
    const level = envelope ? envelope[(first - from) * SPF + i] : 1
    for (let ch = 0; ch < 2; ch++) {
      const v = pcm[j * 2 + ch]
      out[((first - from) * SPF + i) * 2 + ch] +=
        gain[ch] * level * (v + (pcm[(j + 1) * 2 + ch] - v) * (x - j))
    }
  }
}

async function readPcm(
  sink: AudioSampleSink,
  origin: number,
  begin: number,
  length: number,
  mode?: ChannelMode,
) {
  const pcm = new Float32Array(Math.max(0, length) * 2)
  if (length <= 0) return pcm
  for await (const s of sink.samples(
    Math.max(0, origin + begin / SR - 0.05),
    origin + (begin + length) / SR,
  )) {
    try {
      const pos = Math.round((s.timestamp - origin) * SR) - begin
      const arr = new Float32Array(s.numberOfFrames)
      const last = Math.min(length, pos + Math.round((s.numberOfFrames * SR) / s.sampleRate))
      const planes = sourcePlanes(mode, s.numberOfChannels)
      for (let ch = 0; ch < 2; ch++) {
        if (ch === 0 || planes[0] !== planes[1])
          s.copyTo(arr, { format: 'f32-planar', planeIndex: planes[ch] })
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
  if (mode === 'mono') downmixStereo(pcm)
  return pcm
}
