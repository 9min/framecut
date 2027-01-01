import type { Edition } from './language-delivery.ts'
import {
  Output,
  StreamTarget,
  BufferTarget,
  Mp4OutputFormat,
  CanvasSource,
  AudioSampleSource,
  AudioSample,
  canEncodeAudio,
  canEncodeVideo,
} from 'mediabunny'
import { deliver, type Format } from './delivery.ts'
import { duration, FPS, SR, fitAspect, type Project, type Range } from './model.ts'
import { LoudnessMeter } from './loudness.ts'
import { audioPlan } from './audio-plan.ts'
import { Bank, frames, mix, type Sources } from './media.ts'

self.onmessage = async ({
  data,
}: {
  data: {
    format?: Format
    checkAudio?: boolean
    editions?: Edition[]
    p: Project
    files: Sources
    size: number
    handle?: FileSystemFileHandle
    span?: Range
  }
}) => {
  const { p, files, size, handle } = data
  const bank = new Bank()
  bank.files = files
  try {
    const [width, height] = fitAspect(p.ratio, size)
    const { a, b } = data.span ?? { a: 0, b: duration(p) }
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b > duration(p) || b <= a)
      throw Error('내보낼 구간을 확인하세요.')
    const meter = data.checkAudio && data.format !== 'png' ? new LoudnessMeter() : undefined
    if (data.format === 'wav' || data.format === 'png') {
      await deliver(data.format, p, bank, a, b, width, height, handle, meter)
      return
    }

    const span = { a, b }
    const variants = data.editions
    if (variants) {
      const { languageZip } = await import('./zip-delivery.ts')
      const result = await languageZip(
        p,
        span,
        size,
        variants,
        async (project, lane, i) => {
          const progress = (fraction: number) =>
            self.postMessage({ progress: (i + fraction) / variants.length, lane })
          progress(0)
          const { buffer } = await mp4(project, bank, size, span, progress)
          return buffer!
        },
        handle,
      )
      self.postMessage(result)
      return
    }
    const { buffer, before } = await mp4(
      p,
      bank,
      size,
      span,
      (progress) => self.postMessage({ progress }),
      handle,
      meter,
    )
    if (buffer) self.postMessage({ buffer, before }, { transfer: [buffer] })
    else self.postMessage({ saved: true, before })
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : String(e) })
  } finally {
    bank.dispose()
  }
}

async function mp4(
  p: Project,
  bank: Bank,
  size: number,
  { a, b }: Range,
  progress: (n: number) => void,
  handle?: FileSystemFileHandle,
  meter?: LoudnessMeter,
) {
  const [width, height] = fitAspect(p.ratio, size)
  const count = b - a,
    plan = audioPlan(p, a, b),
    hasAudio = plan.count > 0
  const bitrate = size >= 2160 ? 40000000 : size >= 1080 ? 12000000 : 6000000
  if (
    !(await canEncodeVideo('avc', { width, height, bitrate })) ||
    (hasAudio && !(await canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: SR, bitrate: 192000 })))
  )
    throw Error('H.264 또는 AAC 인코더가 없습니다. 최신 Chrome에서 다시 시도하세요.')
  const target = handle
    ? new StreamTarget(await handle.createWritable(), { chunked: true, chunkSize: 4194304 })
    : new BufferTarget()
  const out = new Output({
    target,
    format: new Mp4OutputFormat({ fastStart: handle ? false : 'in-memory' }),
  })
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d', { alpha: false })!
  const video = new CanvasSource(canvas, { codec: 'avc', bitrate, keyFrameInterval: 2 })
  out.addVideoTrack(video, { frameRate: FPS })
  const audio = hasAudio ? new AudioSampleSource({ codec: 'aac', bitrate: 192000 }) : null
  if (audio) out.addAudioTrack(audio)
  await out.start()
  const sound = mix(p, bank, a, b, plan)
  try {
    for await (const frame of frames(p, bank, a, b)) {
      const outputFrame = frame.index - a
      try {
        frame.draw(ctx)
      } finally {
        frame.close()
      }
      await video.add(outputFrame / FPS, 1 / FPS)
      if (audio && outputFrame % 6 === 0) {
        const chunk = (await sound.next()).value
        if (!chunk) throw Error('오디오 구간이 비어 있습니다.')
        meter?.push(chunk.samples)
        const sample = new AudioSample({
          timestamp: outputFrame / FPS,
          format: 'f32',
          data: chunk.samples,
          sampleRate: SR,
          numberOfChannels: 2,
        })
        try {
          await audio.add(sample)
        } finally {
          sample.close()
        }
      }
      if (outputFrame % 5 === 0) progress((outputFrame + 1) / count)
    }
  } finally {
    await sound.return()
  }
  video.close()
  audio?.close()
  await out.finalize()

  const before = hasAudio ? meter?.finish({ a, b }) : undefined
  return { buffer: target instanceof BufferTarget ? target.buffer : undefined, before }
}
