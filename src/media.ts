import { isAudio, isVideo, layout } from './tracks.ts'
import { ColorPipeline, clipShape } from './color-pipeline.ts'
import { titlePaint } from './titles.ts'
import { childProject } from './sequences.ts'
import { audioPlan } from './audio-plan.ts'
import { seams, type Seam } from './transitions.ts'
import { pictureTime } from './retime.ts'
import { timedAudio, type PitchBuffer } from './speed-audio.ts'
import { ImageCache, inspectStill, type Drawable } from './stills.ts'
import { fadeLevel } from './fades.ts'
import { pose } from './motion.ts'
import type { Input, AudioSampleSink, VideoSampleSink, AudioSample, VideoSample } from 'mediabunny'
import { at, clamp, duration, FPS, id, SR, SPF, stop, type Asset, type Clip, type Project } from './model.ts'
export type Sources = Record<string, Blob>
type Source = { input: Input; video?: VideoSampleSink; audio?: AudioSampleSink; origin: number }
export class Bank {
  colors?: ColorPipeline
  stills = new ImageCache()
  proxy?: Bank
  retired: Bank[] = []
  video(a: Asset) {
    if (!this.proxy?.files[a.id]) return this.get(a)
    const bank = this.proxy
    return bank.get({ ...a, hasSound: false }).catch(() => {
      delete bank.files[a.id]
      return this.get(a)
    })
  }
  clearRetired() {
    for (const bank of this.retired.splice(0)) bank.dispose()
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

export async function inspect(file: File): Promise<Asset> {
  if (/^image\/(png|jpeg|webp)$/i.test(file.type) || /\.(png|jpe?g|webp)$/i.test(file.name))
    return inspectStill(file)
  const { ALL_FORMATS, AudioSampleSink, BlobSource, CanvasSink, Input } = await import('./codecs.ts')
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
  try {
    const [v, a] = await Promise.all([input.getPrimaryVideoTrack(), input.getPrimaryAudioTrack()])
    if (!v && !a) throw Error('영상 또는 오디오 트랙이 없습니다.')
    if ((v && !(await v.canDecode())) || (a && !(await a.canDecode())))
      throw Error('이 브라우저에서 코덱을 지원하지 않습니다.')
    const primary = (v || a)!
    const origin = Math.max(0, await primary.getFirstTimestamp())
    const seconds = (await primary.computeDuration()) - origin
    if (!Number.isFinite(seconds) || seconds <= 0) throw Error('재생 시간을 알 수 없습니다.')
    const asset: Asset = {
      id: id(),
      name: file.name,
      kind: v ? 'video' : 'audio',
      frames: Math.max(1, Math.round(seconds * FPS)),
      width: v ? await v.getDisplayWidth() : 0,
      height: v ? await v.getDisplayHeight() : 0,
      hasSound: !!a,
      poster: '',
      strip: '',
    }
    if (v) {
      const sink = new CanvasSink(v, { width: 256, height: 144, fit: 'cover', poolSize: 1 })
      const thumb = document.createElement('canvas')
      thumb.width = 8 * 144
      thumb.height = 81
      const ctx = thumb.getContext('2d')!
      let i = 0
      for await (const pic of sink.canvasesAtTimestamps(
        Array.from({ length: 8 }, (_, i) => origin + (seconds * (i + 0.1)) / 8),
      )) {
        if (pic) {
          ctx.drawImage(pic.canvas, i * 144, 0, 144, 81)
          if (!i) {
            const poster = document.createElement('canvas')
            poster.width = 256
            poster.height = 144
            poster.getContext('2d')!.drawImage(pic.canvas, 0, 0)
            asset.poster = poster.toDataURL('image/jpeg', 0.84)
          }
        }
        i++
      }
      asset.strip = thumb.toDataURL('image/jpeg', 0.77)
    }
    if (!v && a && seconds <= 180) {
      const peaks = Array.from({ length: 800 }, () => 0)
      for await (const s of new AudioSampleSink(a).samples()) {
        try {
          const i = clamp(Math.floor(((s.timestamp - origin) / seconds) * 800), 0, 799)
          const d = new Float32Array(s.numberOfFrames)
          s.copyTo(d, { format: 'f32-planar', planeIndex: 0 })
          for (let k = 0; k < d.length; k += 4) peaks[i] = Math.max(peaks[i], Math.abs(d[k]) * 255)
        } finally {
          s.close()
        }
      }
      asset.peaks = peaks
    }
    return asset
  } finally {
    input.dispose()
  }
}
type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
function paint(ctx: Context, c: Clip, bank: Bank, p: Project, sample?: Drawable | null) {
  const { width: w, height: h } = ctx.canvas
  const corrected = c.brightness !== 100 || c.contrast !== 100 || c.saturation !== 100
  const hasLook = c.grade?.look && c.grade.amount !== 0
  if (c.adjustment && (!c.opacity || (!corrected && !hasLook))) return
  ctx.save()
  ctx.globalAlpha *= c.opacity / 100
  ctx.translate(w * (0.5 + c.x / 100), h * (0.5 + c.y / 100))
  ctx.rotate((c.angle * Math.PI) / 180)
  ctx.scale(c.scale / 100, c.scale / 100)
  if (c.lane === 'T1') {
    titlePaint(ctx, c, w, h)
  } else if (sample || c.adjustment) {
    if (corrected)
      ctx.filter =
        'brightness(' + c.brightness + '%) contrast(' + c.contrast + '%) saturate(' + c.saturation + '%)'
    if (c.adjustment) {
      // The mask moves in sequence coordinates. Keep the underlying picture fixed.
      clipShape(ctx, c.grade ?? {}, w, h)
      ctx.resetTransform()
      if (hasLook) {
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
          c.grade!,
          p.looks?.find((l) => l.id === c.grade!.look),
        )
        ctx.drawImage(input, 0, 0)
      } else ctx.drawImage(ctx.canvas, 0, 0)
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
    const g = c.grade
    if (g && (g.crop || (g.matte && g.matte !== 'none'))) clipShape(ctx, g, vw, vh)
    if (g && (g.chroma || (g.look && g.amount !== 0))) {
      const factor = Math.min(sample.displayWidth / vw, Math.max(1, c.scale / 100))
      const canvas = (bank.colors ??= new ColorPipeline()).filter(
        sample,
        vw * factor,
        vh * factor,
        g,
        p.looks?.find((l) => l.id === g.look),
      )
      ctx.drawImage(canvas, -vw / 2, -vh / 2, vw, vh)
    } else sample.draw(ctx, -vw / 2, -vh / 2, vw, vh)
  }
  ctx.restore()
}
function* stamps(c: Clip, first: number, end: number, origin: number, limit?: number) {
  for (let f = first; f < Math.min(stop(c), end); f++) {
    let pos = c.offset + f - c.start
    if (limit !== undefined && c.clock && !c.visual) pos = clamp(pos, 0, c.clock.duration - 1)
    const source = pictureTime(c, pos)
    yield origin + (limit === undefined ? source : clamp(source, 0, limit - 1)) / FPS + 0.00001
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
  limit?: number,
): VS {
  const batch = clamp(Math.floor(24_000_000 / (asset.width * asset.height)), 2, 16)
  for (let start = first; start < Math.min(stop(c), end); start += batch) {
    const times = Array.from(stamps(c, start, Math.min(end, start + batch), origin, limit)).reverse()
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
): AsyncGenerator<Frame> {
  type Child = { source: AsyncGenerator<Frame, void>; buffer?: OffscreenCanvas }
  const children = new Map<Clip, Child>()
  const readers = new Map<Clip, VS>()
  const cuts = seams(p, first, end)
  let buffer: OffscreenCanvas | undefined
  type Layer = { clip: Clip; sample?: Drawable | null; nested?: { reader: Child; frame: Frame } }
  async function nested(c: Clip, i: number, l: Layer) {
    let reader = children.get(c)
    const shift = c.offset - c.start
    if (!reader) {
      const seq = p.sequences?.find((s) => s.id === c.sequence)
      if (!seq) throw Error('중첩 시퀀스를 찾지 못했습니다.')
      reader = { source: frames(childProject(p, seq), bank, i + shift, Math.min(end, stop(c)) + shift, true) }
      children.set(c, reader)
    }
    const step = await reader.source.next()
    if (step.done) throw Error('중첩 시퀀스의 프레임이 부족합니다.')
    l.nested = { reader, frame: step.value }
    if (i + 1 === stop(c)) {
      children.delete(c)
      await reader.source.return()
    }
  }
  function draw(ctx: Context, l: Layer, f: number) {
    const c = l.clip
    if (l.nested) {
      const { reader, frame } = l.nested
      // Ordinary source-over layers can share the parent canvas. Adjustments
      // must never sample or grade a track outside their own sequence.
      if (
        !frame.isolated &&
        !c.motion?.length &&
        !c.grade &&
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
    paint(ctx, c.motion?.length ? { ...c, ...pose(c, f) } : c, bank, p, l.sample)
  }
  function transition(ctx: Context, s: Seam, base: Layer, extra: Layer | undefined, f: number) {
    const { width: w, height: h } = ctx.canvas
    const t = (f - s.start + 0.5) / (s.end - s.start)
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
    const fa = Math.min(f, s.cut - 1),
      fb = Math.max(f, s.cut)
    if (s.kind === 'dissolve') {
      if (!buffer || buffer.width !== w || buffer.height !== h) buffer = new OffscreenCanvas(w, h)
      const target = buffer.getContext('2d')!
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
  const video = p.clips
    .filter((c) => !c.disabled && !isAudio(c.lane) && !p.muted[c.lane] && stop(c) > first && c.start < end)
    .sort((a, b) => a.start - b.start)
  let cursor = 0
  const order = [...layout(p).order.filter(isVideo).reverse(), 'T1']
  const visible = new Map<string, Clip>()
  const byId = new Map(p.assets.map((a) => [a.id, a]))
  async function sample(c: Clip, i: number, layer: Layer, handle = false): Promise<void> {
    const asset = byId.get(c.visual?.id || c.asset)!
    if (asset.kind === 'image') {
      layer.sample = await bank.stills.get(asset, bank.files[asset.id])
      return
    }
    let read = readers.get(c)
    if (!read) {
      const src = await bank.video(asset)
      const limit = handle ? asset.frames : undefined
      read =
        c.clock?.reverse && !c.visual
          ? reverseFrames(src.video!, c, i, end, src.origin, asset, limit)
          : src.video!.samplesAtTimestamps(stamps(c, i, end, src.origin, limit))
      readers.set(c, read)
    }
    const value = (await read.next()).value
    if (!value) throw Error('프레임을 읽을 수 없습니다 · ' + asset.name + ' / ' + i)
    if (i === stop(c) - 1) {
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
    for (let i = first; i < end; i++) {
      const layers: (Layer & { seam?: Seam; extra?: Layer })[] = []
      const close = () =>
        layers.forEach((l) => {
          l.nested?.frame.close()
          l.sample?.close()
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
          if (c.sequence) {
            pending.push(nested(c, i, l))
            continue
          }
          if (c.lane !== 'T1') pending.push(sample(c, i, l))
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
            pending.push(sample(i < s.cut ? s.lead : s.tail, i, l.extra, true))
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
        isolated: transparent && layers.some((l) => l.clip.adjustment),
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
        ...Array.from(children.values(), async (x) => x.source.return()),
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
  const readers = new Map<string, Reader>()
  const cache = new Map<string, PitchBuffer>()
  let left = new Float32Array(0),
    right = new Float32Array(0)
  try {
    for (let f = from; f < end; f += 6) {
      const next = Math.min(end, f + 6),
        n = (next - f) * SPF
      const samples = new Float32Array(n * 2)
      for (const { clip: c, asset, gain } of plan.block(f, next)) {
        if (c.clock) {
          const src = await bank.get(asset)
          await timedAudio(c, src.audio!, src.origin, f, next, samples, gain, cache)
          if (stop(c) <= next) cache.delete(c.id)
          continue
        }
        let r = readers.get(c.id)
        if (!r) {
          const src = await bank.get(asset)
          const t = src.origin + (c.offset + Math.max(0, f - c.start)) / FPS
          r = {
            it: src.audio!.samples(Math.max(0, t - 0.05), src.origin + (c.offset + c.len) / FPS),
            origin: src.origin,
          }
          readers.set(c.id, r)
        }
        const animated = c.volume || c.fadeIn || c.fadeOut
        const cut = Math.min(next, stop(c)) * SPF
        for (;;) {
          const a: AudioSample | void = r.sample || (await r.it.next()).value
          if (!a) break
          r.sample = a
          const begin = (c.start - c.offset) * SPF + Math.round((a.timestamp - r.origin) * SR)
          if (begin >= cut) break
          const last = begin + Math.round((a.numberOfFrames * SR) / a.sampleRate)
          const lo = Math.max(begin, f * SPF, c.start * SPF),
            hi = Math.min(last, cut)
          if (hi > lo) {
            const length = a.numberOfFrames
            if (left.length < length) left = new Float32Array(length)
            a.copyTo(left, { format: 'f32-planar', planeIndex: 0 })
            const mono = a.numberOfChannels === 1
            if (!mono) {
              if (right.length < length) right = new Float32Array(length)
              a.copyTo(right, { format: 'f32-planar', planeIndex: 1 })
            }
            const other = mono ? left : right
            const native = a.sampleRate === SR
            for (let i = lo; i < hi; i++) {
              const dest = (i - f * SPF) * 2
              const level = animated ? fadeLevel(c, i / SPF - c.start + c.offset) : 1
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
      yield { samples, timestamp: f / FPS }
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
