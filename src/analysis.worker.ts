import { neutralTone } from './tone.ts'
import { fitAspect } from './model.ts'
import type { MaskTask } from './mask-path.ts'
import { estimate, type SyncRequest } from './sync-audio.ts'
import { duckEnvelope } from './duck.ts'
import { isAudio } from './tracks.ts'
import { samplePeak, reading, peakPlan, possible } from './normalize.ts'
import { Bank, mix, frames, type Sources } from './media.ts'
import { checkOutput } from './output-level.ts'
import { LoudnessMeter } from './loudness.ts'
import { audioPlan } from './audio-plan.ts'
import { stop, SPF, type Project, type Range } from './model.ts'
import { silences } from './quick.ts'
import type { Op, Analysis } from './commands.ts'

const width = 64,
  height = 36
function descriptor(pixels: Uint8ClampedArray) {
  const hist = new Uint16Array(48)
  for (let i = 0; i < pixels.length; i += 4) {
    hist[pixels[i] >> 4]++
    hist[16 + (pixels[i + 1] >> 4)]++
    hist[32 + (pixels[i + 2] >> 4)]++
  }
  return { pixels, hist }
}
type Feature = ReturnType<typeof descriptor>
function difference(a: Feature, b: Feature) {
  let delta = 0,
    hist = 0
  for (let i = 0; i < a.pixels.length; i += 4) {
    delta +=
      Math.abs(a.pixels[i] - b.pixels[i]) +
      Math.abs(a.pixels[i + 1] - b.pixels[i + 1]) +
      Math.abs(a.pixels[i + 2] - b.pixels[i + 2])
  }
  for (let i = 0; i < a.hist.length; i++) hist += Math.abs(a.hist[i] - b.hist[i])
  const count = width * height * 3
  return (0.8 * delta) / (255 * count) + (0.2 * hist) / (count * 2)
}
async function scenes(project: Project, bank: Bank, request: Extract<Analysis, { type: 'scenes' }>) {
  const c = project.clips[0],
    a = project.assets.find((a) => a.id === (c.visual?.id || c.asset))
  if (isAudio(c.lane) || a?.kind !== 'video') throw Error('분석할 동영상 클립을 선택하세요.')
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })!
  const raw = {
    ...project,
    clips: [
      {
        ...c,
        grade: undefined,
        blend: undefined,
        ...neutralTone,
        angle: 0,
        opacity: 100,
        x: 0,
        y: 0,
        scale: 100,
        brightness: 100,
        saturation: 100,
        contrast: 100,
        motion: undefined,
      },
    ],
  }
  const threshold = 0.38 - (request.sensitivity ?? 50) * 0.003
  const cuts: number[] = []
  let first: Feature | undefined,
    second: Feature | undefined,
    d = 0,
    suppress = false
  for await (const frame of frames(raw, bank, c.start, stop(c))) {
    try {
      frame.draw(ctx)
    } finally {
      frame.close()
    }
    const third = descriptor(ctx.getImageData(0, 0, width, height).data)
    const e = second ? difference(second, third) : 0
    if (first && second && d >= threshold && !suppress) {
      const sustained = difference(first, third)
      const flash = e >= threshold && sustained < threshold * 0.65
      const cut = frame.index - 1
      if (
        !flash &&
        sustained >= threshold * 0.72 &&
        cut - (cuts.at(-1) ?? c.start) >= 4 &&
        stop(c) - cut >= 4
      )
        cuts.push(cut)
      suppress = flash
    } else suppress = false
    first = second
    second = third
    d = e
    if (cuts.length > 200) throw Error('장면이 200개를 넘습니다. 민감도를 낮추거나 클립을 나눠 주세요.')
    if ((frame.index - c.start) % 15 === 0) self.postMessage({ progress: (frame.index - c.start) / c.len })
  }
  if (!cuts.length) throw Error('뚜렷한 컷을 찾지 못했습니다. 민감도를 올려 보세요.')
  const ops: Op[] =
    request.mode === 'markers'
      ? cuts.filter((f) => !project.markers.includes(f)).map((frame) => ({ type: 'marker', frame }))
      : cuts.map((frame) => ({ type: 'split', id: c.id, frame }))
  if (!ops.length) throw Error('이미 모든 장면에 마커가 있습니다.')
  return ops
}
self.onmessage = async ({
  data,
}: {
  data: {
    project: Project
    files: Sources
    request:
      | MaskTask
      | { type: 'balanceFrame'; frame: number; transparent: boolean }
      | import('./match-color.ts').ColorTask
      | Exclude<Analysis, { type: 'matchColor' | 'cameraSync' | 'audioSync' | 'trackMask' | 'whiteBalance' }>
      | SyncRequest
      | { type: 'loudness'; range: Range }
      | { type: 'output'; file: Blob; frames: number }
  }
}) => {
  const bank = new Bank()
  bank.files = data.files
  const { project, request } = data
  try {
    if (request.type === 'colorFrames') {
      const { matchFrames } = await import('./match-analysis.ts')
      const result = await matchFrames(project, bank, request)
      self.postMessage(result, { transfer: [result.before.data.buffer, result.after.data.buffer] })
      return
    }
    if (request.type === 'balanceFrame') {
      const [width, height] = fitAspect(project.ratio, 540)
      const surface = new OffscreenCanvas(width, height)
      const ctx = surface.getContext('2d', { willReadFrequently: true })!
      for await (const frame of frames(
        project,
        bank,
        request.frame,
        request.frame + 1,
        request.transparent,
      )) {
        try {
          frame.draw(ctx)
          const pixels = ctx.getImageData(0, 0, width, height)
          self.postMessage(pixels, { transfer: [pixels.data.buffer] })
        } finally {
          frame.close()
        }
        return
      }
      throw Error('미리보기 화면을 가져올 수 없습니다.')
    }
    if (request.type === 'trackMask') {
      const { trackRegion } = await import('./track-region.ts')
      const [w, h] = fitAspect(project.ratio, 270)
      const canvas = new OffscreenCanvas(w, h)
      const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: false })!
      async function* read(a: number, b: number) {
        for await (const frame of frames(project, bank, a, b)) {
          try {
            frame.draw(ctx)
          } finally {
            frame.close()
          }
          const rgba = ctx.getImageData(0, 0, w, h).data
          const y = new Uint8Array(w * h)
          for (let i = 0, j = 0; i < y.length; i++, j += 4)
            y[i] = (77 * rgba[j] + 150 * rgba[j + 1] + 29 * rgba[j + 2]) >> 8
          yield y
        }
      }
      const { target, region, anchor, shape, replace } = request
      self.postMessage(
        await trackRegion(
          target,
          region,
          shape,
          anchor,
          w,
          h,
          read,
          (progress) => self.postMessage({ progress }),
          replace,
        ),
      )
      return
    }
    if (request.type === 'waveSync') {
      const result = await estimate(project, bank, request, (progress) => self.postMessage({ progress }))
      self.postMessage(result)
      return
    }
    if (request.type === 'output') {
      const result = await checkOutput(request.file, request.frames, (progress) =>
        self.postMessage({ progress }),
      )
      self.postMessage(result)
      return
    }
    if (request.type === 'loudness') {
      const { a, b } = request.range
      const meter = new LoudnessMeter()
      const plan = audioPlan(project, a, b)
      let done = 0,
        updated = 0
      if (plan.count)
        for await (const { samples } of mix(project, bank, a, b, plan)) {
          meter.push(samples)
          done += samples.length / (2 * SPF)
          if (performance.now() - updated > 75) {
            self.postMessage({ progress: done / (b - a) })
            updated = performance.now()
          }
        }
      self.postMessage({ reading: meter.finish(request.range) })
      return
    }
    if (request.type === 'duck') {
      const [target, ...clips] = project.clips
      if (!possible(project, target)) throw Error('소리를 줄일 클립의 음소거와 잠금을 확인하세요.')
      const source = { ...project, clips, mixer: undefined }
      const power = new Float32Array(target.len)
      let i = 0,
        last = 0
      for await (const { samples } of mix(source, bank, target.start, stop(target))) {
        for (let j = 0; j < samples.length; j += SPF * 2) {
          let energy = 0
          for (let k = j; k < j + SPF * 2; k++) energy += samples[k] ** 2
          power[i++] = energy / (SPF * 2)
        }
        const percent = Math.floor((i * 100) / target.len)
        if (percent > last) {
          last = percent
          self.postMessage({ progress: percent / 100 })
        }
      }
      const duck = duckEnvelope(power, target.start, request)
      const ops: Op[] = [{ type: 'volume', id: target.id, points: duck.points, replace: true }]
      self.postMessage({ ops, duck })
      return
    }
    if (request.type === 'beats') {
      const { BeatFinder, beatMarkers } = await import('./beats.ts')
      const c = project.clips[0]
      if (!possible(project, c)) throw Error('소리가 켜진 영상이나 오디오 클립을 선택하세요.')
      const detector = new BeatFinder()
      const raw = { ...project, mixer: undefined }
      let done = 0,
        percent = 0
      for await (const { samples } of mix(raw, bank, c.start, stop(c))) {
        detector.push(samples)
        done += samples.length
        const next = Math.floor((done * 100) / (c.len * SPF * 2))
        if (next > percent) {
          self.postMessage({ progress: next / 100 })
          percent = next
        }
      }
      const ops = beatMarkers(detector.positions(c.start, c.len, request), project.markers)
      self.postMessage({ ops })
      return
    }
    if (request.type === 'normalize') {
      const measured = []
      let processed = 0,
        last = 0
      const total = project.clips.reduce((n, c) => n + c.len, 0) * SPF * 2
      for (const c of project.clips) {
        if (!possible(project, c)) throw Error('음소거되지 않은 소리 있는 클립을 선택하세요.')
        const raw = { ...project, muted: {}, mixer: undefined, clips: [{ ...c, gain: 0 }] }
        let max = 0
        for await (const { samples } of mix(raw, bank, c.start, stop(c))) {
          max = samplePeak(max, samples)
          processed += samples.length
          const percent = Math.floor((processed * 100) / total)
          if (percent > last) {
            last = percent
            self.postMessage({ progress: percent / 100 })
          }
        }
        measured.push(reading(c, max))
      }
      const peaks = peakPlan(measured, request.targetDb ?? -1)
      const ops: Op[] = peaks
        .filter((r) => r.db !== null && r.next !== r.gain)
        .map((r) => ({ type: 'change', id: r.id, patch: { gain: r.next } }))
      self.postMessage({ ops, peaks })
      return
    }
    const ops =
      request.type === 'scenes'
        ? await scenes(project, bank, request)
        : await silences(
            project,
            project.clips[0],
            bank,
            request.minimum ?? 0.7,
            request.padding ?? 0.1,
            new AbortController().signal,
            (n) => self.postMessage({ progress: n }),
          )
    self.postMessage({ ops })
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : '미디어 분석에 실패했습니다.' })
  } finally {
    bank.dispose()
  }
}
