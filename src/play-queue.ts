import { FPS, SR, SPF, type Project, type Range } from './model.ts'
import { repeatedFrames, repeatedSound } from './repeat.ts'
import { audioPlan } from './audio-plan.ts'
import { frames, mix, type Bank, type Frame } from './media.ts'

import { trimPreroll, type Packet } from './primed-audio.ts'
export type Meter = (l: number, r: number, reset?: boolean) => void
type ScheduleStats = { underruns: number }

class PictureStream {
  readonly pictures: Frame[] = []
  private filling = false
  private done = false
  private closed = false
  constructor(
    private source: ReturnType<typeof frames>,
    private report: (error: unknown) => void,
  ) {}
  async fill(count = 5) {
    if (this.filling || this.done || this.closed) return
    this.filling = true
    try {
      while (this.pictures.length < count && !this.closed) {
        const frame = await this.source.next()
        if (frame.done) {
          this.done = true
          break
        }
        if (this.closed) {
          frame.value.close()
          break
        }
        this.pictures.push(frame.value)
      }
    } finally {
      this.filling = false
    }
  }

  pump() {
    if (!this.filling && !this.done && this.pictures.length < 5)
      void this.fill().catch((e) => {
        if (!this.closed) this.report(e)
      })
  }
  close() {
    this.closed = true
    this.pictures.splice(0).forEach((frame) => frame.close())
    void this.source.return(undefined).catch(this.report)
  }
}
// Each sound revision schedules independently against the same output clock.
export class PlayQueue {
  private video?: PictureStream
  get ownsVideo() {
    return this.video !== undefined
  }
  get pictures() {
    return this.video!.pictures
  }
  // Only transfer ownership when the sound becomes audible. A canceled
  // edit cannot close the active frames or disrupt a pending decode.
  inheritVideo(previous: PlayQueue) {
    if (this.video) return false
    this.video = previous.video
    previous.video = undefined
    return true
  }
  readonly levels = new Map<number, [number, number]>()
  readonly bus: GainNode
  private readonly sound?: AsyncGenerator<Packet, void, unknown>
  private readonly players = new Set<AudioBufferSourceNode>()
  private primed?: Packet
  private repeatedLevels?: { start: number; len: number }
  private scheduled = -Infinity
  private scheduling = false
  private exhausted = false
  closed = false

  constructor(
    private ac: AudioContext,
    bank: Bank,
    readonly project: Project,
    readonly from: number,
    readonly end: number,
    private meters: Set<Meter>,
    private report: (error: unknown) => void,
    repeat: Range | undefined,
    canvas: HTMLCanvasElement | null,
    step = 1,
    soundOnly = false,
    read = frames,
  ) {
    if (!soundOnly)
      this.video = new PictureStream(
        repeat
          ? repeatedFrames(project, bank, from, repeat, canvas, step, read)
          : read(project, bank, from, end, false, step),
        this.report,
      )
    const plan = audioPlan(project, repeat?.a ?? from, repeat?.b ?? end)
    if (plan.count)
      this.sound = repeat ? repeatedSound(project, bank, from, repeat) : mix(project, bank, from, end, plan)
    this.bus = ac.createGain()
    this.bus.connect(ac.destination)
  }
  moveAudioBoundary(frame: number) {
    if (this.closed || this.video || this.scheduling || this.scheduled !== -Infinity) return false
    if (!this.sound) return true
    const suffix = this.primed && trimPreroll(this.primed, frame)
    if (!suffix) return false
    this.primed = suffix
    return true
  }
  async prepare(count = 5) {
    const [, audio] = await Promise.all([this.video?.fill(count), this.sound?.next()])
    if (audio?.value && !this.closed) this.primed = audio.value
  }
  pump(epoch: number, stats: ScheduleStats) {
    if (this.closed) return
    this.video?.pump()
    if (this.sound && !this.exhausted && !this.scheduling && this.ac.currentTime + 0.4 > this.scheduled)
      void this.schedule(epoch, stats).catch((e) => {
        if (!this.closed) this.report(e)
      })
  }
  // The first packet is already decoded, so this schedules it synchronously
  // before the old bus starts fading out at the chosen frame boundary.
  private async schedule(epoch: number, stats: ScheduleStats) {
    this.scheduling = true
    const ac = this.ac
    try {
      while (!this.closed && this.scheduled < ac.currentTime + 0.7) {
        const s = this.primed ?? (await this.sound!.next()).value
        this.primed = undefined
        if (!s) {
          this.exhausted = true
          break
        }
        if (this.closed) break
        if (this.meters.size) {
          const first = Math.round(s.timestamp * FPS)
          for (let i = 0; i < s.samples.length; i += 2 * SPF) {
            let left = 0,
              right = 0
            for (let j = i; j < i + 2 * SPF; j += 2) {
              left = Math.max(left, Math.abs(s.samples[j]))
              right = Math.max(right, Math.abs(s.samples[j + 1]))
            }
            this.levels.set(first + i / (2 * SPF), [left, right])
          }
        }
        const buf = ac.createBuffer(2, s.samples.length / 2, SR)
        for (let k = 0; k < 2; k++) {
          const ch = buf.getChannelData(k)
          for (let i = 0; i < ch.length; i++) ch[i] = s.samples[i * 2 + k]
        }
        const when = epoch + s.timestamp,
          late = Math.max(0, ac.currentTime - when)
        if (late > 0.001) stats.underruns++
        if (s.cycle || late < buf.duration) {
          const player = ac.createBufferSource()
          player.buffer = buf
          player.connect(this.bus)
          this.players.add(player)
          player.onended = () => {
            this.players.delete(player)
            player.disconnect()
          }
          if (s.cycle) {
            player.loop = true
            this.repeatedLevels = { start: Math.round(s.timestamp * FPS), len: s.cycle }
            this.exhausted = true
          }
          player.start(Math.max(ac.currentTime, when), s.cycle ? late % buf.duration : late)
          if (s.cycle) break
        }
        this.scheduled = when + buf.duration
      }
    } finally {
      this.scheduling = false
    }
  }
  showLevels(last: number) {
    if (!this.levels.size) return
    const repeat = this.repeatedLevels
    if (repeat && last >= repeat.start) {
      const level = this.levels.get(repeat.start + ((last - repeat.start) % repeat.len))
      if (level) for (const meter of this.meters) meter(level[0], level[1])
      return
    }
    let l = 0,
      r = 0
    for (const [idx, pair] of this.levels) {
      if (idx > last) break
      l = Math.max(l, pair[0])
      r = Math.max(r, pair[1])
      this.levels.delete(idx)
    }
    for (const meter of this.meters) meter(l, r)
  }
  close() {
    if (this.closed) return
    this.closed = true
    this.bus.disconnect()
    for (const player of this.players) {
      player.onended = null
      player.stop()
      player.disconnect()
    }
    this.players.clear()
    this.levels.clear()
    this.primed = undefined
    this.video?.close()
    if (this.sound) void this.sound.return(undefined).catch(this.report)
  }
}
