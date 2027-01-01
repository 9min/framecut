import { sampleGradient, clock as gradientClock } from './gradient-keys.ts'
import { activeEQ, EqualizerState } from './equalizer.ts'
import { sourcePlanes } from './audio-channels.ts'
import { mixing } from './blends.ts'
import { frameCandidates, timelineIndex, assetIndex, indexSize } from './frame-index.ts'
import { isAudio, isVideo, layout, isText, textRows } from './tracks.ts'
import { SoftMask } from './soft-mask.ts'
import { hasTone } from './tone.ts'
import { ColorPipeline, clipShape } from './color-pipeline.ts'
import { titlePaint } from './titles.ts'
import type { PausedFrames } from './paused-frames.ts'
import { holdFrame } from './held-frame.ts'
import { childProject } from './sequences.ts'
import { SequenceLevels } from './sequence-levels.ts'
import { audioPlan } from './audio-plan.ts'
import { seams, type Seam } from './transitions.ts'
import { pictureTime, sampleMargin } from './retime.ts'
import { timedAudio, type PitchBuffer } from './speed-audio.ts'
export { inspect } from './inspect-file.ts'
import { ImageCache, type Drawable } from './stills.ts'
import { fillLevels } from './audio-levels.ts'
import { pose } from './motion.ts'
import type { Input, AudioSampleSink, VideoSampleSink, AudioSample, VideoSample } from 'mediabunny'
import { at, clamp, duration, FPS, SR, SPF, stop, type Asset, type Clip, type Project } from './model.ts'
import { editTicks, strideTicks } from './output-rates.ts'
export type Sources = Record<string, Blob>
type Source = { input: Input; video?: VideoSampleSink; audio?: AudioSampleSink; origin: number }
export class Bank {
  // Only the interactive monitor changes this flag. Export and analysis
  // workers always create their own bank with grading enabled.
  bypassColor = false
  soft?: SoftMask
  colors?: ColorPipeline
  sourceLayer?: OffscreenCanvas
  mosaic?: OffscreenCanvas[]
  stills = new ImageCache()
  proxy?: Bank
  retired: Bank[] = []
  previewReady?: Promise<void>
  video(a: Asset) {
    if (this.previewReady && !a.url && Math.max(a.width, a.height) > 960)
      return this.previewReady.then(() => this.videoSource(a))
    return this.videoSource(a)
  }
  private videoSource(a: Asset) {
    if (!this.proxy?.files[a.id]) return this.get(a)
    const bank = this.proxy
    return bank.get({ ...a, hasSound: false }).catch(() => {
      delete bank.files[a.id]
      return this.get(a)
    })
  }
  // The timeline and multicam monitor share proxy inputs. A change of
  // cache must leave readers of the old files alive until their queues stop.
  private readers = 0
  holdPreview() {
    this.readers++
    let released = false
    return () => {
      if (released) return
      released = true
      if (--this.readers === 0) for (const bank of this.retired.splice(0)) bank.dispose()
    }
  }
  retirePreview(previous: Bank) {
    if (this.readers) this.retired.push(previous)
    else previous.dispose()
  }
  map = new Map<string, Promise<Source>>()
  files: Sources = {}
  get(asset: Asset) {
    let result = this.map.get(asset.id)
    if (!result) {
      result = this.open(asset)
      this.map.set(asset.id, result)
      result.catch(() => {
        if (this.map.get(asset.id) === result) this.map.delete(asset.id)
      })
    }
    return result
  }
  async open(asset: Asset): Promise<Source> {
    const { ALL_FORMATS, AudioSampleSink, BlobSource, Input, UrlSource, VideoSampleSink } =
      await import('./codecs.ts')
    const f = this.files[asset.id]
    if (!f && !asset.url) throw Error('원본을 다시 연결하세요 · ' + asset.name)
    const input = new Input({
      source: f ? new BlobSource(f) : new UrlSource(new URL(asset.url!, location.origin)),
      formats: ALL_FORMATS,
    })
    try {
      const [v, a] = await Promise.all([input.getPrimaryVideoTrack(), input.getPrimaryAudioTrack()])
      if ((asset.width && !v) || (asset.hasSound && !a)) throw Error('미디어 트랙을 읽을 수 없습니다.')
      return {
        input,
        video: v ? new VideoSampleSink(v) : undefined,
        audio: a ? new AudioSampleSink(a) : undefined,
        origin: Math.max(0, await (v || a)!.getFirstTimestamp()),
      }
    } catch (e) {
      input.dispose()
      throw e
    }
  }
  retain(assets: Asset[]) {
    if (this.sourceLayer && !assets.some((a) => a.sourceColor)) this.sourceLayer = undefined
    const active = new Set(assets.map((a) => a.id))
    for (const [id, entry] of this.map)
      if (!active.has(id)) {
        this.map.delete(id)
        void entry.then(
          (x) => x.input.dispose(),
          () => {},
        )
      }
  }
  dispose() {
    this.colors?.dispose()
    this.colors = undefined
    this.sourceLayer = undefined
    this.mosaic = undefined
    this.soft = undefined
    this.stills.evict(0)
    this.map.forEach((p) =>
      p.then(
        (x) => x.input.dispose(),
        () => {},
      ),
    )
    this.map.clear()
  }
}

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
// Block size is relative to a 1080px short edge. The same grid is used in proxies,
// thumbnails, the program monitor and exports. Never read the main canvas back into JS.
function mosaic(
  ctx: Context,
  bank: Bank,
  block: number,
  source: Drawable | HTMLCanvasElement | OffscreenCanvas,
  w: number,
  h: number,
  centered: boolean,
) {
  const factor = 1080 / (Math.min(w, h) * block)
  const cols = clamp(Math.round(w * factor), 1, 1024),
    rows = clamp(Math.round(h * factor), 1, 1024)
  // Repeated 2:1 reductions average neighbouring samples even on canvases that
  // implement large minification with a single bilinear lookup.
  const levels = (bank.mosaic ??= [])
  const max = Math.max(cols, rows)
  let step = max <= 256 ? 4 : max <= 512 ? 2 : 1
  let grid: OffscreenCanvas
  for (; ; step /= 2) {
    const width = cols * step,
      height = rows * step
    grid = levels[step] ??= new OffscreenCanvas(width, height)
    if (grid.width !== width || grid.height !== height) {
      grid.width = width
      grid.height = height
    }
    const tiny = grid.getContext('2d')!
    tiny.clearRect(0, 0, width, height)
    if ('draw' in source) source.draw(tiny, 0, 0, width, height)
    else tiny.drawImage(source, 0, 0, width, height)
    if (step === 1) break
    source = grid
  }
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(grid, centered ? -w / 2 : 0, centered ? -h / 2 : 0, w, h)
}
function paint(ctx: Context, c: Clip, bank: Bank, p: Project, sample?: Drawable | null) {
  const { width: w, height: h } = ctx.canvas
  const tone = !bank.bypassColor && hasTone(c) ? c : undefined
  const corrected = !bank.bypassColor && (c.brightness !== 100 || c.contrast !== 100 || c.saturation !== 100)
  const hasLook = !bank.bypassColor && c.grade?.look && c.grade.amount !== 0
  const block = c.grade?.pixelSize
  if (c.adjustment && (!c.opacity || (!corrected && !hasLook && !tone && !block && !mixing(c)))) return
  ctx.save()
  ctx.globalAlpha *= c.opacity / 100
  if (c.blend && c.blend !== 'normal') ctx.globalCompositeOperation = c.blend
  ctx.translate(w * (0.5 + c.x / 100), h * (0.5 + c.y / 100))
  ctx.rotate((c.angle * Math.PI) / 180)
  ctx.scale(c.scale / 100, c.scale / 100)
  if (isText(c.lane)) {
    titlePaint(ctx, c, w, h)
  } else if (sample || c.adjustment) {
    if (corrected)
      ctx.filter =
        'brightness(' + c.brightness + '%) contrast(' + c.contrast + '%) saturate(' + c.saturation + '%)'
    const g = c.grade
    const soft = g?.feather || g?.invertMask || g?.gradient ? (bank.soft ??= new SoftMask()) : undefined
    const target = soft?.begin(ctx) ?? ctx
    if (c.adjustment) {
      // The mask moves in sequence coordinates. Keep the underlying picture fixed.
      if (!soft) clipShape(ctx, g ?? {}, w, h)
      target.resetTransform()
      let source: OffscreenCanvas | HTMLCanvasElement = ctx.canvas
      if (hasLook || tone) {
        const pipeline = (bank.colors ??= new ColorPipeline())
        const input = pipeline.filter(
          {
            displayWidth: w,
            displayHeight: h,
            close: () => {},
            draw: (target) => target.drawImage(ctx.canvas, 0, 0),
          },
          w,
          h,
          g ?? {},
          hasLook ? p.looks?.find((l) => l.id === g!.look) : undefined,
          tone,
        )
        source = input
      }
      if (block) mosaic(target, bank, block, source, w, h, false)
      else target.drawImage(source, 0, 0)
      soft?.finish(ctx, g!, w, h)
      ctx.restore()
      return
    }
    if (!sample) {
      ctx.restore()
      return
    }
    const s = Math.min(w / sample.displayWidth, h / sample.displayHeight)
    const vw = sample.displayWidth * s,
      vh = sample.displayHeight * s
    if (!soft && g && (g.polygon || g.crop || (g.matte && g.matte !== 'none'))) clipShape(ctx, g, vw, vh)
    if (g?.chroma || hasLook || tone) {
      const factor = Math.min(sample.displayWidth / vw, Math.max(1, c.scale / 100))
      const canvas = (bank.colors ??= new ColorPipeline()).filter(
        sample,
        vw * factor,
        vh * factor,
        g ?? {},
        hasLook ? p.looks?.find((l) => l.id === g!.look) : undefined,
        tone,
      )
      if (block) mosaic(target, bank, block, canvas, vw, vh, true)
      else target.drawImage(canvas, -vw / 2, -vh / 2, vw, vh)
    } else if (block) mosaic(target, bank, block, sample, vw, vh, true)
    else sample.draw(target, -vw / 2, -vh / 2, vw, vh)
    soft?.finish(ctx, g!, vw, vh)
  }
  ctx.restore()
}
// Apply the camera's correction before clip color, keying, masking and
// transitions. A plain clip only needs the existing color pass. When effects
// stack, finish the source pass before touching the shared GPU buffers again.
function paintSource(
  ctx: Context,
  c: Clip,
  bank: Bank,
  p: Project,
  sample: Drawable,
  preset: NonNullable<Asset['sourceColor']>,
) {
  if (
    !hasTone(c) &&
    c.brightness === 100 &&
    c.saturation === 100 &&
    c.contrast === 100 &&
    !c.grade?.chroma &&
    !c.grade?.look &&
    !c.grade?.pixelSize
  ) {
    paint(
      ctx,
      { ...c, ...preset.values, grade: preset.lut ? { ...c.grade, ...preset.lut } : c.grade },
      bank,
      p,
      sample,
    )
    return
  }
  const { displayWidth: w, displayHeight: h } = sample
  const fit = Math.min(ctx.canvas.width / w, ctx.canvas.height / h)
  const scale = Math.min(1, fit * Math.max(1, c.scale / 100), Math.sqrt((3840 * 2160) / (w * h)))
  const width = Math.max(1, Math.round(w * scale)),
    height = Math.max(1, Math.round(h * scale))
  const canvas = (bank.sourceLayer ??= new OffscreenCanvas(width, height))
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }
  const surface = canvas.getContext('2d')!
  surface.clearRect(0, 0, width, height)
  paint(
    surface,
    {
      ...c,
      ...preset.values,
      grade: preset.lut,
      blend: undefined,
      opacity: 100,
      x: 0,
      y: 0,
      angle: 0,
      scale: 100,
    },
    bank,
    p,
    sample,
  )
  paint(ctx, c, bank, p, {
    displayWidth: w,
    displayHeight: h,
    close() {},
    draw: (target, x, y, vw, vh) => target.drawImage(canvas, x, y, vw, vh),
  })
}
function* stamps(c: Clip, first: number, end: number, origin: number, step: number, limit?: number) {
  const stride = strideTicks(step),
    until = Math.round(Math.min(stop(c), end) * editTicks)
  for (let t = Math.round(first * editTicks); t < until; t += stride) {
    const f = t / editTicks
    let pos = c.offset + f - c.start
    if (limit !== undefined && c.clock && !c.visual && !c.clock.snapFrames)
      pos = clamp(pos, 0, c.clock.duration - step)
    const source = pictureTime(c, pos, step)
    yield (
      origin +
      (limit === undefined ? source : clamp(source, 0, limit - Math.min(step, 1))) / FPS +
      sampleMargin
    )
  }
}
type VS = AsyncGenerator<VideoSample | null, void, unknown>
async function* reverseFrames(
  sink: VideoSampleSink,
  c: Clip,
  first: number,
  end: number,
  origin: number,
  asset: Asset,
  step: number,
  limit?: number,
): VS {
  const batch = clamp(Math.floor(24_000_000 / (asset.width * asset.height)), 2, 16)
  const stride = batch * strideTicks(step),
    until = Math.round(Math.min(stop(c), end) * editTicks)
  for (let t = Math.round(first * editTicks); t < until; t += stride) {
    const start = t / editTicks
    const times = Array.from(
      stamps(c, start, Math.min(end, start + batch * step), origin, step, limit),
    ).reverse()
    const chunk: (VideoSample | null)[] = []
    try {
      for await (const s of sink.samplesAtTimestamps(times)) chunk.push(s)
      while (chunk.length) yield chunk.pop()!
    } finally {
      for (const s of chunk) s?.close()
    }
  }
}
// A failed read or cancellation must not orphan another decoder or its late frame.
async function settleAll(pending: Promise<unknown>[]) {
  const results = await Promise.allSettled(pending)
  for (const r of results) if (r.status === 'rejected') throw r.reason
}
export type Frame = {
  index: number
  isolated?: boolean
  draw: (ctx: Context, overlay?: boolean) => void
  close: () => void
}
export async function* frames(
  p: Project,
  bank: Bank,
  first: number,
  end = duration(p),
  transparent = false,
  // Fractional positions follow the output cadence inside every sequence.
  step = 1,
  paused?: PausedFrames,
): AsyncGenerator<Frame> {
  type Child = {
    project: Project
    frames: number
    held?: ReturnType<typeof holdFrame>
    source?: AsyncGenerator<Frame, void>
    buffer?: OffscreenCanvas
  }
  const children = new Map<Clip, Child>()
  const readers = new Map<Clip, VS>()
  // Reuse the timeline rows on single-frame seeks. Continuous playback
  // and export still walk a single sorted range from start to finish.
  const index =
    p.clips.length >= indexSize && end - first <= 1 && step === 1 ? timelineIndex(p.clips) : undefined
  const input = index ? frameCandidates(index, first) : p.clips
  const cuts = seams(p, first, end, input)
  let buffer: OffscreenCanvas | undefined
  type Layer = { clip: Clip; sample?: Drawable | null; nested?: { reader: Child; frame: Frame } }
  async function releaseChild(reader: Child) {
    reader.held?.release()
    await reader.source?.return()
  }
  async function nested(c: Clip, i: number, l: Layer) {
    let reader = children.get(c)
    const shift = c.offset - c.start
    if (!reader) {
      const seq = p.sequences?.find((s) => s.id === c.sequence)
      if (!seq) throw Error('중첩 시퀀스를 찾지 못했습니다.')
      reader = { project: childProject(p, seq), frames: seq.frames }
      children.set(c, reader)
    }
    const pos = i + shift
    if (pos < 0 || pos >= reader.frames) {
      if (!reader.held) {
        const edge = pos < 0 ? 0 : Math.max(0, reader.frames - Math.min(1, step))
        const single = frames(
          reader.project,
          bank,
          edge,
          Math.min(reader.frames, edge + step),
          true,
          step,
          paused,
        )
        try {
          const one = await single.next()
          if (one.done) throw Error('시퀀스 경계의 프레임을 읽을 수 없습니다.')
          reader.held = holdFrame(one.value)
        } finally {
          await single.return(undefined)
        }
      }
      l.nested = { reader, frame: reader.held.acquire() }
    } else {
      if (reader.held) {
        reader.held.release()
        reader.held = undefined
      }
      reader.source ??= frames(
        reader.project,
        bank,
        pos,
        Math.min(reader.frames, Math.min(end, stop(c)) + shift),
        true,
        step,
        paused,
      )
      const item = await reader.source.next()
      if (item.done) throw Error('중첩 시퀀스의 프레임이 부족합니다.')
      l.nested = { reader, frame: item.value }
    }
    if (i + step >= stop(c) - 1e-8) {
      children.delete(c)
      await releaseChild(reader)
    }
  }
  function draw(ctx: Context, l: Layer, f: number) {
    const c = l.clip
    if (l.nested) {
      const { reader, frame } = l.nested
      // Ordinary source-over layers can share the parent canvas. Adjustments
      // must never sample or grade a track outside their own sequence.
      if (
        ctx.globalAlpha === 1 &&
        ctx.globalCompositeOperation === 'source-over' &&
        !frame.isolated &&
        !mixing(c) &&
        !c.motion?.length &&
        !c.grade &&
        !hasTone(c) &&
        c.opacity === 100 &&
        c.scale === 100 &&
        !c.x &&
        !c.y &&
        !c.angle &&
        c.brightness === 100 &&
        c.contrast === 100 &&
        c.saturation === 100
      ) {
        frame.draw(ctx, true)
        return
      }
      const { width, height } = ctx.canvas
      const canvas = (reader.buffer ??= new OffscreenCanvas(width, height))
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
      }
      frame.draw(canvas.getContext('2d')!)
      l.sample = {
        displayWidth: width,
        displayHeight: height,
        draw: (target, x, y, w, h) => target.drawImage(canvas, x, y, w, h),
        close: () => {},
      }
    }
    let state = c.motion?.length ? { ...c, ...pose(c, f, step) } : c
    if (c.grade?.gradient?.keys)
      state = {
        ...state,
        grade: { ...c.grade, gradient: sampleGradient(c.grade.gradient, gradientClock(c, f, step)) },
      }
    const source =
      !bank.bypassColor && l.sample && !c.sequence
        ? byId.get(c.visual?.id || c.asset)?.sourceColor
        : undefined
    if (source && l.sample) paintSource(ctx, state, bank, p, l.sample, source)
    else paint(ctx, state, bank, p, l.sample)
  }
  function transition(ctx: Context, s: Seam, base: Layer, extra: Layer | undefined, f: number) {
    const { width: w, height: h } = ctx.canvas
    const t = Math.min(1, (f - s.start + step / 2) / (s.end - s.start))
    if (!extra) {
      draw(ctx, base, f)
      ctx.save()
      ctx.fillStyle = s.kind === 'black' ? 'black' : 'white'
      ctx.globalAlpha = 1 - Math.abs(2 * t - 1)
      ctx.fillRect(0, 0, w, h)
      ctx.restore()
      return
    }
    const a = f < s.cut ? base : extra,
      b = f < s.cut ? extra : base
    const fa = Math.min(f, s.cut - step),
      fb = Math.max(f, s.cut)
    if (s.kind === 'dissolve') {
      if (!buffer || buffer.width !== w || buffer.height !== h) buffer = new OffscreenCanvas(w, h)
      const target = buffer.getContext('2d')!
      if (mixing(a.clip) || mixing(b.clip)) {
        // Each blend needs the same lower stack. Crossfade the two finished
        // composites, preserving transparent pixels inside a nested sequence.
        target.save()
        target.globalCompositeOperation = 'copy'
        target.drawImage(ctx.canvas, 0, 0)
        target.restore()
        draw(target, b, fb)
        draw(ctx, a, fa)
        ctx.save()
        if (transparent) {
          ctx.globalAlpha = 1 - t
          ctx.globalCompositeOperation = 'destination-in'
          ctx.fillStyle = '#000'
          ctx.fillRect(0, 0, w, h)
          ctx.globalCompositeOperation = 'lighter'
        }
        ctx.globalAlpha = t
        ctx.drawImage(buffer, 0, 0)
        ctx.restore()
        return
      }
      target.clearRect(0, 0, w, h)
      target.save()
      target.globalAlpha = 1 - t
      draw(target, a, fa)
      target.globalAlpha = t
      target.globalCompositeOperation = 'lighter'
      draw(target, b, fb)
      target.restore()
      ctx.drawImage(buffer, 0, 0)
    } else {
      const n = Math.round(t * w),
        right = s.kind === 'wipeRight'
      ctx.save()
      ctx.beginPath()
      ctx.rect(right ? 0 : n, 0, w - n, h)
      ctx.clip()
      draw(ctx, a, fa)
      ctx.restore()
      ctx.save()
      ctx.beginPath()
      ctx.rect(right ? w - n : 0, 0, n, h)
      ctx.clip()
      draw(ctx, b, fb)
      ctx.restore()
    }
  }
  const video = input
    .filter((c) => !c.disabled && !isAudio(c.lane) && !p.muted[c.lane] && stop(c) > first && c.start < end)
    .sort((a, b) => a.start - b.start)
  let cursor = 0
  const tracks = layout(p, index?.byLane.has('V2'))
  const order = [...tracks.order.filter(isVideo).reverse(), ...textRows(tracks).slice().reverse()]
  const visible = new Map<string, Clip>()
  const byId = assetIndex(p.assets)
  async function sample(c: Clip, i: number, layer: Layer, handle = false): Promise<void> {
    const asset = byId.get(c.visual?.id || c.asset)!
    if (asset.kind === 'image') {
      layer.sample = await bank.stills.get(asset, bank.files[asset.id])
      return
    }
    let read = readers.get(c)
    if (!read) {
      const src = await bank.video(asset)
      const limit = handle || c.visual?.drift || c.clock?.snapFrames ? asset.frames : undefined
      if (paused) {
        const stamp = stamps(c, i, end, src.origin, step, limit).next()
        if (stamp.done) throw Error('영상을 읽을 위치를 확인하세요.')
        const sink = src.video!
        const cached = paused.get(sink, stamp.value)
        if (cached) {
          layer.sample = cached
          return
        }
        const picture = await sink.getSample(stamp.value)
        if (!picture) throw Error('프레임을 읽을 수 없습니다 · ' + asset.name + ' / ' + i)
        layer.sample = picture
        paused.put(sink, stamp.value, picture)
        return
      }
      read =
        c.clock?.reverse && !c.visual
          ? reverseFrames(src.video!, c, i, end, src.origin, asset, step, limit)
          : src.video!.samplesAtTimestamps(stamps(c, i, end, src.origin, step, limit))
      readers.set(c, read)
    }
    const value = (await read.next()).value
    if (!value) throw Error('프레임을 읽을 수 없습니다 · ' + asset.name + ' / ' + i)
    if (i + step >= stop(c) - 1e-8) {
      readers.delete(c)
      try {
        await read.return()
      } catch (e) {
        value.close()
        throw e
      }
    }
    layer.sample = value
  }
  try {
    const stride = strideTicks(step),
      until = Math.round(end * editTicks)
    for (let tick = Math.round(first * editTicks); tick < until; tick += stride) {
      const i = tick / editTicks
      const layers: (Layer & { seam?: Seam; extra?: Layer })[] = []
      const close = () =>
        layers.forEach((l) => {
          l.nested?.frame.close()
          l.sample?.close()
          l.extra?.nested?.frame.close()
          l.extra?.sample?.close()
        })
      try {
        while (cursor < video.length && video[cursor].start <= i) {
          const c = video[cursor++]
          visible.set(c.lane, c)
        }
        // Keep paint order independent of decoder completion order.
        const pending: Promise<void>[] = []
        for (const lane of order) {
          const c = visible.get(lane)
          if (!c || !at(c, i)) continue
          const l: (typeof layers)[number] = { clip: c }
          layers.push(l)
          if (c.adjustment) continue
          if (c.sequence) pending.push(nested(c, i, l))
          else if (!isText(c.lane)) pending.push(sample(c, i, l))
          if (!cuts.size) continue
          const pair = cuts.get(c)
          const s =
            pair?.before && i < pair.before.end
              ? pair.before
              : pair?.after && i >= pair.after.start
                ? pair.after
                : undefined
          if (!s) continue
          l.seam = s
          if (s.kind !== 'black' && s.kind !== 'white') {
            l.extra = { clip: i < s.cut ? s.right : s.left }
            const handle = i < s.cut ? s.lead : s.tail
            pending.push(handle.sequence ? nested(handle, i, l.extra) : sample(handle, i, l.extra, true))
          }
        }
        if (pending.length === 1) await pending[0]
        else if (pending.length > 1) await settleAll(pending)
      } catch (e) {
        close()
        throw e
      }
      yield {
        index: i,
        close,
        isolated:
          transparent &&
          layers.some((l) => l.clip.adjustment || mixing(l.clip) || (l.extra && mixing(l.extra.clip))),
        draw(ctx: Context, overlay = false) {
          if (!overlay) {
            if (transparent) ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
            else {
              ctx.fillStyle = '#000'
              ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
            }
          }
          for (const l of layers) {
            if (l.seam) transition(ctx, l.seam, l, l.extra, i)
            else draw(ctx, l, i)
          }
        },
      }
    }
  } finally {
    if (readers.size || children.size)
      await settleAll([
        ...Array.from(readers.values(), async (it) => it.return()),
        ...Array.from(children.values(), releaseChild),
      ])
  }
}
type Reader = { it: AsyncGenerator<AudioSample, void, unknown>; origin: number; sample?: AudioSample }
export async function* mix(
  p: Project,
  bank: Bank,
  from: number,
  end = duration(p),
  plan = audioPlan(p, from, end),
) {
  // Only filtered clips take this path. One shared stereo block includes
  // up to 200ms of preceding audio when starting playback inside a clip.
  const filters = new Map<string, EqualizerState>()
  const unity: [number, number] = [1, 1]
  let scratch: Float32Array | undefined
  const readers = new Map<string, Reader>()
  const cache = new Map<string, PitchBuffer>()
  let gains: Float64Array | undefined
  let levels: SequenceLevels | undefined
  let left = new Float32Array(0),
    right = new Float32Array(0)
  try {
    for (let f = from; f < end; f += 6) {
      const next = Math.min(end, f + 6),
        n = (next - f) * SPF
      const mixed = new Float32Array(n * 2)
      for (const { clip: c, asset, gain: outputGain, level: node } of plan.block(f, next)) {
        let envelope = node ? (levels ??= new SequenceLevels()).block(node, f, n) : undefined
        const source = f - c.start + c.offset
        if (c.volume || (c.fadeIn && source < c.fadeIn.b) || (c.fadeOut && source + next - f > c.fadeOut.a)) {
          gains ??= new Float64Array(6 * SPF)
          fillLevels(gains, c, source, n, envelope)
          envelope = gains
        }
        let filter: EqualizerState | undefined
        let start = f
        const outputEnvelope = envelope
        const limit = Math.min(next, stop(c))
        if (activeEQ(c.eq)) {
          filter = filters.get(c.id)
          if (!filter) {
            filter = new EqualizerState(c.eq)
            filters.set(c.id, filter)
            if (c.start < f) start = Math.max(c.start, f - 6)
          }
          scratch ??= new Float32Array(12 * SPF * 2)
          scratch.fill(0, 0, (limit - start) * SPF * 2)
          envelope = undefined
        }
        const samples = filter ? scratch! : mixed
        const gain = filter ? unity : outputGain
        if (c.clock) {
          const src = await bank.get(asset)
          await timedAudio(c, src.audio!, src.origin, start, next, samples, gain, cache, envelope)
          if (stop(c) <= next) cache.delete(c.id)
        } else {
          let r = readers.get(c.id)
          if (!r) {
            const src = await bank.get(asset)
            const t = src.origin + (c.offset + Math.max(0, start - c.start)) / FPS
            r = {
              it: src.audio!.samples(Math.max(0, t - 0.05), src.origin + (c.offset + c.len) / FPS),
              origin: src.origin,
            }
            readers.set(c.id, r)
          }
          const cut = limit * SPF
          for (;;) {
            const a: AudioSample | void = r.sample || (await r.it.next()).value
            if (!a) break
            r.sample = a
            const begin = (c.start - c.offset) * SPF + Math.round((a.timestamp - r.origin) * SR)
            if (begin >= cut) break
            const last = begin + Math.round((a.numberOfFrames * SR) / a.sampleRate)
            const lo = Math.max(begin, start * SPF, c.start * SPF),
              hi = Math.min(last, cut)
            if (hi > lo) {
              const length = a.numberOfFrames
              if (left.length < length) left = new Float32Array(length)
              const [l, r] = sourcePlanes(c.audioChannels, a.numberOfChannels)
              a.copyTo(left, { format: 'f32-planar', planeIndex: l })
              const mono = l === r
              if (!mono) {
                if (right.length < length) right = new Float32Array(length)
                a.copyTo(right, { format: 'f32-planar', planeIndex: r })
                if (c.audioChannels === 'mono')
                  for (let k = 0; k < length; k++) left[k] = (left[k] + right[k]) * 0.5
              }
              const other = mono || c.audioChannels === 'mono' ? left : right
              const native = a.sampleRate === SR
              for (let i = lo; i < hi; i++) {
                const dest = (i - start * SPF) * 2
                const level = envelope ? envelope[i - f * SPF] : 1
                if (native) {
                  samples[dest] += gain[0] * level * left[i - begin]
                  samples[dest + 1] += gain[1] * level * other[i - begin]
                } else {
                  const pos = ((i - begin) * a.sampleRate) / SR
                  const j = Math.min(length - 1, Math.floor(pos)),
                    k = Math.min(length - 1, j + 1)
                  samples[dest] += gain[0] * level * (left[j] + (left[k] - left[j]) * (pos - j))
                  samples[dest + 1] += gain[1] * level * (other[j] + (other[k] - other[j]) * (pos - j))
                }
              }
            }
            if (last > cut && cut < stop(c) * SPF) break
            a.close()
            r.sample = undefined
          }
          if (stop(c) <= next) {
            readers.delete(c.id)
            r.sample?.close()
            await r.it.return()
          }
        }
        if (filter) {
          // Apply envelopes after filtering, so a fade ending in silence
          // stays silent. Never carry a filter tail into an adjacent clip.
          const count = (limit - f) * SPF,
            skip = (f - start) * SPF
          filter.process(samples, (skip + count) * 2)
          for (let i = 0; i < count; i++) {
            const level = outputEnvelope ? outputEnvelope[i] : 1
            mixed[i * 2] += outputGain[0] * level * samples[(i + skip) * 2]
            mixed[i * 2 + 1] += outputGain[1] * level * samples[(i + skip) * 2 + 1]
          }
          if (stop(c) <= next) filters.delete(c.id)
        }
      }
      yield { samples: mixed, timestamp: f / FPS }
    }
  } finally {
    if (readers.size)
      await settleAll(
        Array.from(readers.values(), async (r) => {
          try {
            r.sample?.close()
          } finally {
            await r.it.return()
          }
        }),
      )
  }
}
