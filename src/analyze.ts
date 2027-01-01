import { maskRegion, maskSource, maskReplacement, type MaskTask, type TrackingResult } from './mask-path.ts'
import { recordingPair } from './recording.ts'
import { cameraFrame } from './camera-time.ts'
import { fitCamera, syncRegions, type CameraAlignment } from './sync-drift.ts'
import type { Angle } from './camera-time.ts'
import { cameraRun } from './multicam.ts'
import { syncWindow, type Alignment, type SyncRequest } from './sync-audio.ts'
import { mediaIds } from './sequences.ts'
import { captionEnvelope, controlClips, type DuckResult } from './duck.ts'
import { isText, type Lane } from './tracks.ts'
import { possible } from './normalize.ts'
import type { PeakResult } from './normalize.ts'
import type { OutputLevel } from './output-level.ts'
import { blank, duration, stop, type Project, type Range } from './model.ts'
import type { Reading } from './loudness.ts'
import type { Sources } from './media.ts'
import type { Op, Analysis } from './commands.ts'

export function analysisRequest(text: string): Exclude<Analysis, { type: 'audioSync' }> | undefined {
  if (text.trim().includes('\n')) return
  const line = text.trim()
  if (/^(?:조정 레이어 )?마스크 ?추적$/.test(line)) return { type: 'trackMask' }
  const drift = line.match(
    /^(?:(?:멀티캠|카메라)\s*)?([2-4])번\s*(?:카메라\s*)?(?:두\s*지점\s*자동\s*싱크|싱크\s*변화\s*분석|드리프트\s*보정)$/,
  )
  if (drift) return { type: 'cameraSync', camera: +drift[1], drift: true }
  const sync = line.match(
    /^(?:(?:멀티캠|카메라)\s*)?([2-4])번\s*(?:카메라\s*)?(?:오디오\s*)?자동\s*(?:싱크|동기화|정렬)$/,
  )
  if (sync) return { type: 'cameraSync', camera: +sync[1] }
  const duck = line.match(
    /^([VAT][1-8])\s*(?:기준\s*)?(?:자동\s*)?덕킹(?:\s*[-−]?(\d+(?:\.\d+)?)\s*(?:dB)?)?$/i,
  )
  if (duck) return { type: 'duck', lane: duck[1].toUpperCase() as Lane, reductionDb: duck[2] ? +duck[2] : 12 }
  const normalize = line.match(
    /^(?:(?:선택한?\s*)?(?:클립|오디오|음량)\s*)?(?:피크\s*)?(?:정규화|노멀라이즈)(?:\s*([-−]?\d+(?:\.\d+)?)\s*(?:dB(?:FS)?)?)?$/i,
  )
  if (normalize)
    return { type: 'normalize', targetDb: normalize[1] ? Number(normalize[1].replace('−', '-')) : -1 }
  if (/장면|무음|컷/.test(line) && /하지\s*마|하지\s*말|말고|하지\s*않|빼고|제외|취소/.test(line))
    throw Error('제외할 구간은 분석 미리보기에서 선택을 해제하세요.')
  if (
    /^(?:선택한? (?:클립|영상)(?:에서|을)? )?(?:장면|컷)(?: 전환)?(?:을|를)?\s*(?:자동 )?(?:찾아|찾기|감지|분할|나눠|분석|마커|구분)/.test(
      line,
    )
  ) {
    if (/삭제|리플|자막|이동|속도/.test(line)) throw Error('장면 감지는 분할 또는 마커 추가로 요청하세요.')
    return { type: 'scenes', mode: /마커/.test(line) ? 'markers' : 'split', sensitivity: 50 }
  }
  if (/무음/.test(line) && /(정리|분석|줄여|삭제|찾기|제거|잘라|찾아)/.test(line)) {
    if (/자막|이동|속도|마커|말고|빼고|제외|하지\s*마/.test(line))
      throw Error('무음 정리만 한 번에 요청하세요. 잠긴 트랙은 유지됩니다.')
    const min =
      line.match(/([\d.]+)\s*초\s*(?:이상(?:의)?|넘는)?\s*무음/) || line.match(/무음\s*([\d.]+)\s*초/)
    const pad = line.match(/(?:앞뒤|양쪽|여백)(?:에|로)?\s*([\d.]+)\s*초/)
    if ((line.match(/\d+(?:\.\d+)?\s*초/g)?.length ?? 0) > Number(!!min) + Number(!!pad))
      throw Error('예시처럼 최소 길이와 여백을 초 단위로 입력하세요.')
    return { type: 'silence', minimum: min ? +min[1] : 0.7, padding: pad ? +pad[1] : 0.1 }
  }
}
type AnalysisResult = {
  ops: Op[]
  tracking?: TrackingResult
  peaks?: PeakResult[]
  duck?: DuckResult
  alignment?: CameraAlignment
}
export function alignSources(
  p: Project,
  files: Sources,
  master: string,
  target: string,
  guess: number,
  bounds: Range,
  anchor: number,
  signal: AbortSignal,
  progress?: (n: number) => void,
  trace = false,
) {
  const assets = [master, target].map((id) => {
    const src = p.assets.find((a) => a.id === id)
    if (!src?.hasSound) throw Error('두 원본 모두 소리가 있어야 자동 정렬할 수 있습니다.')
    return { ...src, poster: '', strip: '', peaks: undefined }
  })
  const len = Math.min(bounds.b - bounds.a, syncWindow)
  const a = Math.max(bounds.a, Math.min(bounds.b - len, anchor - Math.floor(len / 2)))
  if (a < 0 || len < 60 || a + len > assets[0].frames)
    throw Error('기준 영상에서 2초 이상 소리가 있는 구간을 선택하세요.')
  const src: Sources = {}
  for (const x of assets) if (files[x.id]) src[x.id] = files[x.id]
  return runAnalysis<Alignment>(
    { ...blank(), assets },
    src,
    { type: 'waveSync', range: { a, b: a + len }, guess, trace },
    signal,
    progress,
  )
}
export async function alignCamera(
  p: Project,
  files: Sources,
  master: string,
  angle: Angle,
  bounds: Range,
  anchor: number,
  drift: boolean,
  signal: AbortSignal,
  progress?: (n: number) => void,
): Promise<CameraAlignment> {
  const measure = (span: Range, point: number, report?: (n: number) => void) =>
    alignSources(p, files, master, angle.id, cameraFrame(angle, point) - point, span, point, signal, report)
  if (!drift) return measure(bounds, anchor, progress)
  const windows = syncRegions(bounds)
  const points = []
  for (const [i, span] of windows.entries()) {
    signal.throwIfAborted()
    const frame = Math.floor((span.a + span.b - 1) / 2)
    try {
      const result = await measure(span, frame, (n) => progress?.((i + n) / windows.length))
      points.push({ ...result, frame })
    } catch (error) {
      signal.throwIfAborted()
      throw Error(['앞', '중간', '뒤'][i] + ' 구간 · ' + (error as Error).message)
    }
  }
  return fitCamera(angle, bounds, points)
}

export function analyze(
  p: Project,
  id: string | string[],
  files: Sources,
  request: Analysis,
  signal: AbortSignal,
  progress?: (n: number) => void,
): Promise<AnalysisResult> {
  const wanted = Array.isArray(id) ? id : [id]
  const byId = new Map(p.clips.map((c) => [c.id, c]))
  if (
    !wanted.length ||
    new Set(wanted).size !== wanted.length ||
    (wanted.length > 1 && request.type !== 'normalize')
  )
    throw Error('분석 대상을 확인하세요.')
  const clips = wanted.map((key) => {
    const c = byId.get(key)
    if (!c || c.disabled || p.locks[c.lane]) throw Error('잠기지 않은 트랙에서 사용할 클립을 선택하세요.')
    return { ...c, exit: undefined }
  })
  if (request.type === 'trackMask') {
    const target = clips[0]
    const source = maskSource(p, target)
    if (maskReplacement(target) && !request.replace)
      throw Error('기존 모션이 있습니다. 마스크 추적 창에서 교체할지 확인하세요.')
    const ids = mediaIds(source)
    const src = Object.fromEntries(Object.entries(files).filter(([key]) => ids.has(key)))
    const anchor = request.frame ?? target.start
    const region = request.region ?? maskRegion(target, anchor)
    const shape = request.shape ?? target.grade?.matte ?? 'none'
    return runAnalysis<AnalysisResult>(
      source,
      src,
      { type: 'trackMask', target, region, anchor, shape, replace: request.replace },
      signal,
      progress,
    )
  }
  if (request.type === 'audioSync') {
    const { audioId, fit, muteCamera, link, frame } = request
    const pair = recordingPair(
      p,
      p.clips.filter((c) => c.id === clips[0].id || c.id === audioId),
    )
    if (!pair || pair.video.id !== clips[0].id) throw Error('서로 다른 원본의 영상과 외부 녹음을 선택하세요.')
    const { video, audio, guess } = pair
    if (frame !== undefined && (frame < video.start || frame >= stop(video)))
      throw Error('분석 위치를 선택한 영상 안에 두세요.')
    return alignSources(
      p,
      files,
      video.asset,
      audio.asset,
      guess,
      { a: video.offset, b: video.offset + video.len },
      video.offset + (frame ?? video.start) - video.start,
      signal,
      progress,
    ).then((alignment) => ({
      alignment,
      ops: [{ type: 'syncRecording', id: video.id, audioId, fit, muteCamera, link, delta: alignment.delta }],
    }))
  }
  if (request.type === 'cameraSync') {
    const { first, end, angles, cuts } = cameraRun(p, clips[0])
    const angle = angles[request.camera - 1]
    if (!angle) throw Error('멀티캠 편집에서 해당 카메라를 추가하세요.')
    const anchor = request.frame ?? first.start
    if (anchor < first.start || anchor >= end) throw Error('분석 위치를 멀티캠 구간 안에 두세요.')
    return alignCamera(
      p,
      files,
      first.asset,
      angle,
      { a: first.offset, b: first.offset + end - first.start },
      first.offset + anchor - first.start,
      !!request.drift,
      signal,
      progress,
    ).then((alignment) => ({
      alignment,
      ops: [
        {
          type: 'multicam',
          id: first.id,
          cuts,
          angles: angles.map((x) =>
            x === angle ? (alignment.calibration?.angle ?? { id: angle.id, delta: alignment.delta }) : x,
          ),
        },
      ],
    }))
  }
  if (request.type === 'duck') {
    const target = clips[0]
    if (target.len > 30 * 86400) throw Error('24시간 이내의 클립을 선택하세요.')
    if (isText(request.lane)) {
      signal.throwIfAborted()
      if (!possible(p, target)) throw Error('소리를 줄일 클립의 음소거와 잠금을 확인하세요.')
      const duck = captionEnvelope(p, target, request.lane, request)
      return Promise.resolve({
        duck,
        ops: [{ type: 'volume', id: target.id, points: duck.points, replace: true }],
      })
    }
    const controls = controlClips(p, target, request.lane)
    if (!controls.length) throw Error('겹치는 소리가 있는 다른 기준 트랙을 선택하세요.')
    clips.push(...controls.map((c) => ({ ...c, exit: undefined })))
  }
  const ids = new Set(clips.flatMap((c) => [c.asset, c.visual?.id]))
  const src: Sources = {}
  for (const id of ids) if (id && files[id]) src[id] = files[id]
  const project = {
    ...p,
    assets: p.assets
      .filter((a) => ids.has(a.id))
      .map((a) => ({ ...a, poster: '', strip: '', peaks: undefined })),
    clips,
    looks: undefined,
    muted: {},
  }
  return runAnalysis<{ ops: Op[]; peaks?: PeakResult[]; duck?: DuckResult }>(
    project,
    src,
    request,
    signal,
    progress,
  )
}

export function measureMaster(
  p: Project,
  files: Sources,
  signal: AbortSignal,
  span?: Range,
  progress?: (n: number) => void,
) {
  const range = span ?? { a: 0, b: duration(p) }
  if (
    !Number.isSafeInteger(range.a) ||
    !Number.isSafeInteger(range.b) ||
    range.a < 0 ||
    range.b > duration(p) ||
    range.b <= range.a
  )
    throw Error('측정 구간을 확인하세요.')
  const clips = p.clips.filter(
    (c) =>
      c.start < range.b &&
      stop(c) > range.a &&
      (c.asset || c.sequence) &&
      !c.disabled &&
      !c.muted &&
      !p.muted[c.lane] &&
      c.clock?.from !== 0,
  )
  const ids = mediaIds(p, clips)
  const src: Sources = {}
  const assets = p.assets
    .filter((a) => a.hasSound && ids.has(a.id))
    .map((a) => {
      if (files[a.id]) src[a.id] = files[a.id]
      return { ...a, poster: '', strip: '', peaks: undefined }
    })
  return runAnalysis<{ reading: Reading }>(
    { ...p, clips, assets, looks: undefined },
    src,
    { type: 'loudness', range },
    signal,
    progress,
  )
}

export function measureOutput(
  file: Blob,
  frames: number,
  signal: AbortSignal,
  progress?: (v: number) => void,
) {
  return runAnalysis<OutputLevel>(blank(), {}, { type: 'output', file, frames }, signal, progress)
}

function runAnalysis<T>(
  project: Project,
  src: Sources,
  request:
    | MaskTask
    | Exclude<Analysis, { type: 'cameraSync' | 'audioSync' | 'trackMask' }>
    | SyncRequest
    | { type: 'loudness'; range: Range }
    | { type: 'output'; file: Blob; frames: number },
  signal: AbortSignal,
  progress?: (n: number) => void,
) {
  signal.throwIfAborted()
  return new Promise<T>((resolve, reject) => {
    const w = new Worker(new URL('./analysis.worker.ts', import.meta.url), { type: 'module' })
    function close() {
      signal.removeEventListener('abort', cancel)
      w.terminate()
    }
    function cancel() {
      close()
      reject(signal.reason)
    }
    signal.addEventListener('abort', cancel, { once: true })
    w.onerror = () => {
      close()
      reject(Error('로컬 분석 모듈을 확인하세요.'))
    }
    w.onmessage = ({ data }) => {
      if (data.progress !== undefined) {
        progress?.(data.progress)
        return
      }
      close()
      if (data.error) reject(Error(data.error))
      else resolve(data)
    }
    try {
      w.postMessage({ project, files: src, request })
    } catch (e) {
      close()
      reject(e)
    }
  })
}
