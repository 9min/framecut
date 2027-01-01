import type { VideoSampleSink, VideoSample } from 'mediabunny'

// Only the monitor's repeated requests for a single playhead position enter
// this cache. Source identity distinguishes proxy swaps, relinks and projects.
// Each paint owns its clone, never the cached reference.
export class PausedFrames {
  private saved: { sink: VideoSampleSink; time: number; picture: VideoSample }[] = []
  private pixels = 0
  private closed = false
  get(sink: VideoSampleSink, time: number) {
    const item = this.saved.find((v) => v.sink === sink && v.time === time)
    if (!item) return
    try {
      return item.picture.clone()
    } catch {
      // Decoders can evict resources. Stop retaining samples until the next seek.
      this.release()
      return
    }
  }
  put(sink: VideoSampleSink, time: number, picture: VideoSample) {
    if (this.closed || this.saved.length >= 8 || this.saved.some((v) => v.sink === sink && v.time === time))
      return
    const pixels = picture.codedWidth * picture.codedHeight
    if (!(pixels > 0) || pixels + this.pixels > 3840 * 2160) return
    try {
      this.saved.push({ sink, time, picture: picture.clone() })
    } catch {
      return
    }
    this.pixels += pixels
  }
  release() {
    this.closed = true
    for (const v of this.saved) v.picture.close()
    this.saved = []
  }
}

export class PausedPosition {
  private project = ''
  private frame = -1
  private timer?: ReturnType<typeof setTimeout>
  private held?: PausedFrames
  request(project: string, frame: number) {
    if (this.project !== project || this.frame !== frame) {
      this.reset()
      this.project = project
      this.frame = frame
      return
    }
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.reset(), 1800)
    return (this.held ??= new PausedFrames())
  }
  reset() {
    clearTimeout(this.timer)
    this.held?.release()
    this.held = undefined
    this.project = ''
    this.frame = -1
  }
}
