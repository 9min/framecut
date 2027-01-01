import { SR, SPF } from './model.ts'
import { LoudnessMeter, type Reading } from './loudness.ts'

export type OutputLevel = {
  reading: Reading | null
  samples: number
  origin: number
}

// Keep the decoded tail. AAC priming samples before time zero are not played.
// Feed the decoded samples directly to the meter so peaks above 0 dBFS survive.
export async function checkOutput(
  file: Blob,
  expectedFrames: number,
  progress: (v: number) => void,
): Promise<OutputLevel> {
  const { Input, ALL_FORMATS, AudioSampleSink, BlobSource } = await import('./codecs.ts')
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
  try {
    const audio = await input.getPrimaryAudioTrack()
    if (!audio) return { reading: null, samples: 0, origin: 0 }
    if (!(await audio.canDecode())) throw Error('이 브라우저에서 출력 오디오를 디코딩할 수 없습니다.')
    const meter = new LoudnessMeter()
    let buffer = new Float32Array(0)
    let samples = 0,
      origin = 0,
      last = 0
    for await (const sample of new AudioSampleSink(audio).samples()) {
      try {
        if (sample.sampleRate !== SR || sample.numberOfChannels !== 2)
          throw Error('48kHz 스테레오로 출력한 파일만 지원합니다.')
        const first = Math.round(sample.timestamp * SR)
        const skip = Math.max(0, -first)
        const count = sample.numberOfFrames - skip
        if (count <= 0) continue
        if (!samples) origin = (first + skip) / SR
        const length = count * 2
        if (buffer.length < length) buffer = new Float32Array(length)
        const block = buffer.subarray(0, length)
        sample.copyTo(block, { format: 'f32', planeIndex: 0, frameOffset: skip, frameCount: count })
        meter.push(block)
        samples += count
        const now = performance.now()
        if (now - last >= 100) {
          progress(Math.min(0.99, samples / (expectedFrames * SPF)))
          last = now
        }
      } finally {
        sample.close()
      }
    }
    if (!samples) throw Error('오디오 트랙에 읽을 수 있는 샘플이 없습니다.')
    return { reading: meter.finish({ a: 0, b: Math.ceil(samples / SPF) }), samples, origin }
  } finally {
    input.dispose()
  }
}
