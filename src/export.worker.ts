import { outputTiming, videoTicks, editTicks, isOutputRate } from './output-rates.ts'
import { videoBitrate, type FrameRate, type Edition } from './delivery-settings.ts'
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

// Keep one encoder open across preview play/pause. Resume at the next edit sample
// instead of restarting the job or changing the encoded presentation timestamps.
let hold: Promise<void> | undefined
let release: (() => void) | undefined
self.onmessage = async ({
  data,
}: {
  data:
    | { previewHold: boolean }
    | {
        picturesOnly?: boolean
        format?: Format
        checkAudio?: boolean
        editions?: Edition[]
        p: Project
        files: Sources
        size: number
        fps?: FrameRate
        bitrateMbps?: number
        handle?: FileSystemFileHandle
        span?: Range
      }
}) => {
  if ('previewHold' in data) {
    if (data.previewHold)
      hold ??= new Promise<void>((resolve) => {
        release = resolve
      })
    else {
      release?.()
      release = undefined
      hold = undefined
    }
    return
  }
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
      await deliver(data.format, p, bank, a, b, width, height, handle, meter, () => hold)
      return
    }

    const fps = data.fps ?? 30
    if (!isOutputRate(fps)) throw Error('지원하지 않는 출력 프레임 속도입니다.')
    const bitrate = videoBitrate(size, fps, data.bitrateMbps)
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
          const { buffer } = await mp4(project, bank, size, span, fps, bitrate, progress)
          return buffer!
        },
        handle,
        fps,
        data.bitrateMbps,
      )
      self.postMessage(result)
      return
    }
    const { buffer, before } = await mp4(
      p,
      bank,
      size,
      span,
      fps,
      bitrate,
      (progress) => self.postMessage({ progress }),
      handle,
      meter,
      data.picturesOnly,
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
  fps: FrameRate,
  bitrate: number,
  progress: (n: number) => void,
  handle?: FileSystemFileHandle,
  meter?: LoudnessMeter,
  picturesOnly = false,
) {
  const [width, height] = fitAspect(p.ratio, size)
  const { rate, count, ticks, step } = outputTiming(fps, b - a)
  const plan = picturesOnly ? undefined : audioPlan(p, a, b),
    hasAudio = !!plan?.count
  if (!(await canEncodeVideo('avc', { width, height, bitrate, frameRate: rate })))
    throw Error(
      '이 브라우저는 ' +
        width +
        ' × ' +
        height +
        ' · ' +
        fps +
        ' fps H.264 출력을 지원하지 않습니다. 해상도나 프레임 속도, 비트레이트를 낮춰 보세요.',
    )
  if (hasAudio && !(await canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: SR, bitrate: 192000 })))
    throw Error('이 브라우저에서 AAC 오디오를 인코딩할 수 없습니다.')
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
  out.addVideoTrack(video, { frameRate: rate })
  const audio = hasAudio ? new AudioSampleSource({ codec: 'aac', bitrate: 192000 }) : null
  if (audio) out.addAudioTrack(audio)
  await out.start()
  const sound = plan ? mix(p, bank, a, b, plan) : undefined
  try {
    let outputFrame = 0,
      audioFrame = 0
    const interval = Math.round(rate / 6)
    for await (const frame of frames(p, bank, a, b, false, step)) {
      try {
        if (hold) await hold
        frame.draw(ctx)
      } finally {
        frame.close()
      }
      await video.add((outputFrame * ticks) / videoTicks, ticks / videoTicks)
      outputFrame++
      // A packet covers up to six edit frames. Feed it as soon as its
      // start is inside the output interval, even for short trailing cuts.
      if (audio && audioFrame < b - a && audioFrame * editTicks < outputFrame * ticks) {
        const chunk = (await sound!.next()).value
        if (!chunk) throw Error('오디오 구간이 비어 있습니다.')
        meter?.push(chunk.samples)
        const sample = new AudioSample({
          timestamp: audioFrame / FPS,
          format: 'f32',
          data: chunk.samples,
          sampleRate: SR,
          numberOfChannels: 2,
        })
        try {
          await audio.add(sample)
          audioFrame += (chunk.samples.length * FPS) / (2 * SR)
        } finally {
          sample.close()
        }
      }
      if (outputFrame % interval === 0 || outputFrame === count) progress(outputFrame / count)
    }
    if (outputFrame !== count || (audio && audioFrame !== b - a))
      throw Error('출력 구간의 영상과 소리 길이를 확인하세요.')
  } finally {
    await sound?.return()
  }
  video.close()
  audio?.close()
  await out.finalize()

  const before = hasAudio ? meter?.finish({ a, b }) : undefined
  return { buffer: target instanceof BufferTarget ? target.buffer : undefined, before }
}
