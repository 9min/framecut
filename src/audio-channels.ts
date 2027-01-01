export const channelModes = ['stereo', 'left', 'right', 'swap', 'mono'] as const
export type ChannelMode = (typeof channelModes)[number]
export const channelNames: Record<ChannelMode, string> = {
  stereo: '원본',
  left: '왼쪽만 양쪽으로',
  right: '오른쪽만 양쪽으로',
  swap: '좌우 교환',
  mono: '모노 믹스',
}

// The decoder's original planes are only read. downmix may reuse a private
// PCM buffer once both channels are available. Duplicate mono at unity gain.
export function sourcePlanes(mode: ChannelMode | undefined, channels: number): [number, number] {
  if (channels < 2 || mode === 'left') return [0, 0]
  if (mode === 'right') return [1, 1]
  if (mode === 'swap') return [1, 0]
  return [0, 1]
}
export function downmixStereo(pcm: Float32Array) {
  for (let i = 0; i < pcm.length; i += 2) pcm[i] = pcm[i + 1] = (pcm[i] + pcm[i + 1]) * 0.5
}
