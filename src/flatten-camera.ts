import { audioTarget } from './audio-edits.ts'
import { moveGradient } from './gradient-keys.ts'
import { clip, stop, type Project } from './model.ts'
import { micSpan, projectMic } from './camera-mic.ts'
import type { Clock } from './retime.ts'
import { cameraRun } from './multicam.ts'

export type FlattenCamera = { type: 'flattenCamera'; id: string; scope?: 'shot' | 'run' }

// Plan the entire operation before changing the timeline. Send the original
// dialogue to a track with the same bus, once across the contiguous run.
export function flattenPlan(p: Project, op: FlattenCamera) {
  const c = p.clips.find((x) => x.id === op.id)
  if (!c?.rig) throw Error('멀티캠을 적용한 컷을 선택하세요.')
  if (p.locks[c.lane]) throw Error(c.lane + ' 트랙이 잠겨 있습니다.')
  if (op.scope !== undefined && op.scope !== 'run' && op.scope !== 'shot')
    throw Error('변환할 범위를 확인하세요.')
  const run = op.scope === 'shot' ? [c] : cameraRun(p, c).run
  const first = run[0],
    end = stop(run.at(-1)!)
  if (first.group) throw Error('그룹 해제 후 일반 컷으로 바꾸세요.')
  const master = p.assets.find((a) => a.id === first.asset)!
  const calibrated = new Map<string, { base: number; clock: Clock }>()
  // Keep any available handles, using one clock per source across all cuts.
  for (const x of run) {
    const a = x.visual
    if (!a?.drift) continue
    let timing = calibrated.get(a.id)
    if (!timing) {
      const frames = p.assets.find((asset) => asset.id === a.id)!.frames
      const span = micSpan(a, { ...first, start: 0, offset: 0 }, master.frames, frames)
      if (!span?.clock || span.len > 2592000) throw Error('싱크 보정 속도와 원본 길이를 확인하세요.')
      timing = { base: span.start, clock: { ...span.clock, snapFrames: true } }
      calibrated.set(a.id, timing)
    }
    if (x.offset < timing.base || x.offset + x.len > timing.base + timing.clock.duration)
      throw Error('보정한 원본의 끝에 여유가 부족합니다. 해당 컷의 양 끝을 확인하세요.')
  }
  const assets = new Map(p.assets.map((a) => [a.id, a]))
  const sounds = first.muted
    ? []
    : first.pinnedMic
      ? [projectMic({ ...first, len: end - first.start }, assets.get(first.pinnedMic))]
      : first.followAudio
        ? run
            .map((c) => projectMic(c, c.visual && assets.get(c.visual.id)))
            .filter((c) => assets.get(c.asset)?.hasSound)
        : master.hasSound
          ? [{ ...first, len: end - first.start }]
          : []
  const sound = sounds.length
    ? audioTarget(p, { ...sounds[0], start: first.start, len: end - first.start })
    : undefined
  return { first, run, end, master, sound, sounds, assets, calibrated }
}

export function flattenCamera(p: Project, op: FlattenCamera) {
  const { run, sound, sounds, assets, calibrated } = flattenPlan(p, op)
  const selected = new Set(run)
  const clips = p.clips.map((x) => {
    if (!selected.has(x)) return x
    const timing = x.visual && calibrated.get(x.visual.id)
    const delta = timing ? -timing.base : (x.visual?.delta ?? 0)
    return {
      ...x,
      asset: x.visual?.id ?? x.asset,
      offset: x.offset + delta,
      clock: timing?.clock,
      rig: undefined,
      followAudio: undefined,
      pinnedMic: undefined,
      visual: undefined,
      ...(delta && x.grade?.gradient?.keys ? { grade: moveGradient(x, delta) } : {}),
      motion: delta ? x.motion?.map((k) => ({ ...k, frame: k.frame + delta })) : x.motion,
      muted: true,
      audioChannels: undefined,
      eq: undefined,
      volume: undefined,
      fadeIn: undefined,
      fadeOut: undefined,
      gain: 0,
    }
  })
  if (sound)
    for (const mic of sounds) {
      const { offset, len, clock, gain, volume, fadeIn, fadeOut, disabled, color, audioChannels } = mic
      clips.push({
        ...clip(assets.get(mic.asset), mic.start, sound.lane),
        len,
        offset,
        clock,
        gain,
        audioChannels,
        eq: mic.eq,
        volume,
        fadeIn,
        fadeOut,
        disabled,
        color,
      })
    }
  return { ...(sound?.project ?? p), clips }
}
