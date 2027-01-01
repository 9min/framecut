import type { Asset, Clip, Project } from './model.ts'
import type { Clock } from './retime.ts'
import type { Angle } from './camera-time.ts'

// The picture picks whole frames. Audio uses one continuous mapping across
// the full run, so drift never drops or repeats an entire video frame of PCM.
export function micSpan(angle: Angle, first: Clip, end: number, frames: number) {
  const d = angle.drift
  const slope = d ? d.change / (d.b - d.a) : 0
  const rate = 1 + slope
  if (rate < 0.25 || rate > 4) return
  const source = first.offset + angle.delta + slope * (first.offset - (d?.a ?? 0))
  const a = Math.max(0, Math.ceil(-source / rate - 1e-8))
  const b = Math.min(end - first.start, Math.floor((frames - source) / rate + 1e-8))
  if (b <= a) return
  const start = first.start + a
  const len = b - a
  const lo = Math.max(0, source + a * rate)
  if (!d) return { start, len, offset: lo }
  const hi = Math.min(frames, source + b * rate)
  const clock: Clock = { lo, hi, duration: len, from: rate * 100, to: rate * 100, reverse: false }
  return { start, len, offset: 0, clock }
}

export function micAngle(c: Clip) {
  return c.pinnedMic ? c.rig?.find((a) => a.id === c.pinnedMic) : c.followAudio ? c.visual : undefined
}

// Only project the audio path. The edit clock and every picture edit stay on
// camera one. Keep one microphone for the entire shot even at a drifted edge.
export function projectMic(c: Clip, camera?: Asset): Clip {
  const angle = micAngle(c)
  if (!angle || !camera?.hasSound || camera.id !== angle.id) return c
  const span = micSpan(angle, c, c.start + c.len, camera.frames)
  if (!span || span.len !== c.len) return c
  const delta = span.offset - c.offset
  const shift = (fade: Clip['fadeIn']) => fade && { ...fade, a: fade.a + delta, b: fade.b + delta }
  return {
    ...c,
    ...span,
    asset: camera.id,
    rig: undefined,
    visual: undefined,
    followAudio: undefined,
    pinnedMic: undefined,
    volume: delta ? c.volume?.map((k) => ({ ...k, frame: k.frame + delta })) : c.volume,
    fadeIn: delta ? shift(c.fadeIn) : c.fadeIn,
    fadeOut: delta ? shift(c.fadeOut) : c.fadeOut,
  }
}
export function soundingClip(p: Pick<Project, 'assets'>, c: Clip) {
  const mic = micAngle(c)
  return mic
    ? projectMic(
        c,
        p.assets.find((a) => a.id === mic.id),
      )
    : c
}
export function soundSource(p: Pick<Project, 'assets'>, c: Clip) {
  const { asset } = soundingClip(p, c)
  return p.assets.find((a) => a.id === asset)
}
