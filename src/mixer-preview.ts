import type { Equalizer } from './equalizer.ts'
import { flat, type MixerEdit } from './mixer.ts'
import { reusePictures, type Project, type Range } from './model.ts'
import type { Monitor } from './playback.ts'

// Reuse the immutable project, with a transient fader position. A drag must
// never create an undo entry or a saved project until the gesture ends.
export function auditionMixer(p: Project, { bus, patch }: MixerEdit) {
  const mixer = { ...p.mixer, [bus]: { ...flat, ...p.mixer?.[bus], ...patch } }
  return reusePictures(p, { ...p, mixer })
}
export type AudioMonitor = {
  project: Project
  engine: Pick<Monitor, 'running' | 'revise'>
  loop?: Range
  current: () => Project
}
type EqMove = { type: 'equalizer'; id: string; eq: Equalizer }
export function auditionEqualizer(p: Project, input: EqMove) {
  const index = p.clips.findIndex((c) => c.id === input.id)
  if (index === -1 || p.locks[p.clips[index].lane]) return p
  const clips = p.clips.slice()
  clips[index] = { ...clips[index], eq: input.eq }
  return reusePictures(p, { ...p, clips })
}
export class MixerPreview {
  private last = -Infinity
  private timer?: number
  private pending?: MixerEdit | EqMove
  private current?: () => Project
  private heard = false
  private project: Project
  private monitor: Pick<Monitor, 'revise' | 'running'>
  private loop?: Range
  constructor(
    project: Project,
    monitor: Pick<Monitor, 'revise' | 'running'>,
    loop?: Range,
    current?: () => Project,
  ) {
    this.current = current
    this.project = project
    this.monitor = monitor
    this.loop = loop
  }
  move(request: MixerEdit | EqMove) {
    if (!this.monitor.running) return
    this.pending = request
    if (this.timer !== undefined) return
    // Allow time for the scheduled audio boundary to pass before preparing
    // the next sound. Only the latest pointer event in the interval matters.
    const delay = this.last + (this.loop ? 165 : 95) - performance.now()
    if (delay <= 0) this.play()
    else this.timer = globalThis.setTimeout(() => this.play(), delay)
  }
  private play() {
    this.timer = undefined
    if (!this.pending || !this.monitor.running) return
    this.last = performance.now()
    const input = this.pending
    this.pending = undefined
    if (this.current && this.current() !== this.project) return
    const preview =
      input.type === 'mixer' ? auditionMixer(this.project, input) : auditionEqualizer(this.project, input)
    if (preview !== this.project && this.monitor.revise(preview, this.loop)) this.heard = true
  }
  finish(restore: boolean) {
    globalThis.clearTimeout(this.timer)
    this.timer = undefined
    this.pending = undefined
    this.last = -Infinity
    if (restore && this.heard && this.monitor.running)
      this.monitor.revise(this.current?.() ?? this.project, this.loop)
    this.heard = false
  }
}
