import type { InputAudioTrack, InputVideoTrack } from 'mediabunny'

export type MediaInfo = {
  bytes: number
  containerBps?: number
  videoCodec?: string
  estimatedFps?: number
  unevenTiming?: boolean
  sampledFrames?: number
  audioCodec?: string
  sampleRate?: number
  channels?: number
}

// This only examines packet metadata near the start. A missing optional
// property must not turn a decodable file into a failed import.
export async function readInfo(
  bytes: number,
  seconds: number,
  video: InputVideoTrack | null,
  audio: InputAudioTrack | null,
): Promise<MediaInfo> {
  const [videoCodec, metrics, audioCodec, sampleRate, channels] = await Promise.all([
    video?.getCodec().catch(() => null),
    video?.computeFrameRateMetrics({ targetPacketCount: 256 }).catch(() => null),
    audio?.getCodec().catch(() => null),
    audio?.getSampleRate().catch(() => null),
    audio?.getNumberOfChannels().catch(() => null),
  ])
  const info: MediaInfo = { bytes }
  const bps = Math.round((bytes * 8) / seconds)
  if (Number.isSafeInteger(bps) && bps > 0) info.containerBps = bps
  if (videoCodec) info.videoCodec = videoCodec
  if (metrics && metrics.probedPacketCount >= 2) {
    const fps = metrics.frameRateIsConstant ? metrics.bestGuessFrameRate : metrics.averageFrameRate
    if (Number.isFinite(fps) && fps >= 0.001 && fps <= 10000) {
      info.estimatedFps = +fps.toFixed(3)
      info.unevenTiming = !metrics.frameRateIsConstant
      info.sampledFrames = metrics.probedPacketCount
    }
  }
  if (audioCodec) info.audioCodec = audioCodec
  if (sampleRate && Number.isSafeInteger(sampleRate) && sampleRate > 0) info.sampleRate = sampleRate
  if (channels && Number.isSafeInteger(channels) && channels > 0) info.channels = channels
  return info
}

const codecs: Record<string, string> = {
  avc: 'H.264',
  hevc: 'HEVC',
  vp9: 'VP9',
  av1: 'AV1',
  aac: 'AAC',
  opus: 'Opus',
  flac: 'FLAC',
}
export const codecLabel = (name: string) => (Object.hasOwn(codecs, name) ? codecs[name] : name.toUpperCase())
export const frameLabel = (info?: MediaInfo) =>
  info?.estimatedFps ? (info.unevenTiming ? '평균 ' : '') + info.estimatedFps + ' fps' : ''
