import { sampleSource } from './balance.ts'
import { frames, type Bank } from './media.ts'
import { duration, fitAspect, type Project } from './model.ts'
import {
  channelLevels,
  colorSuggestion,
  difference,
  protectedLevels,
  rollOff,
  type ColorChange,
  type ColorTask,
  type ColorResult,
} from './match-color.ts'

export async function matchFrames(p: Project, bank: Bank, task: ColorTask): Promise<ColorResult> {
  const c = p.clips.find((x) => x.id === task.id)
  if (!c) throw Error('색을 맞출 클립을 선택하세요.')
  const source = sampleSource(p, c, task.frame)
  // Keep all current grading on the chosen clip. In particular the result
  // is measured after LUT, mask and adjustment opacity, not a raw estimate.
  const target = { ...c, exit: undefined }
  source.clips[source.clips.length - 1] = target
  const [width, height] = fitAspect(p.ratio, 270)
  const surface = new OffscreenCanvas(width, height)
  const ctx = surface.getContext('2d', { willReadFrequently: true })!
  const render = async (project: Project, frame: number) => {
    for await (const picture of frames(project, bank, frame, frame + 1)) {
      try {
        picture.draw(ctx)
        return ctx.getImageData(0, 0, width, height)
      } finally {
        picture.close()
      }
    }
    throw Error('색을 비교할 수 없습니다.')
  }
  const ref = task.reference
  if (typeof ref === 'number' && (!Number.isSafeInteger(ref) || ref < 0 || ref >= duration(p)))
    throw Error('기준 프레임을 타임라인 안에 지정하세요.')
  const reference = channelLevels(typeof ref === 'number' ? await render(p, ref) : ref)
  // Decode each active target layer once. All candidates below share the
  // same read-only samples and a private editable copy of this clip.
  for await (const picture of frames(source, bank, task.frame, task.frame + 1)) {
    try {
      const measure = (patch?: ColorChange) => {
        if (patch) Object.assign(target, { highlights: c.highlights }, patch)
        picture.draw(ctx)
        return ctx.getImageData(0, 0, width, height)
      }
      const before = measure()
      const current = channelLevels(before)
      const baseline = difference(current, reference, task.mode)
      if (baseline < 0.035) throw Error('두 장면의 색이 이미 비슷합니다.')
      // A local adjustment can affect only a small region. Confirm that the
      // measured difference actually shrinks before offering the operation.
      let protectedRange = false
      for (const scale of [1, 0.65, 0.4, 0.25, 0.125, 0.0625]) {
        const strength = Math.max(1, task.strength * scale)
        const proposal = colorSuggestion(c, current, reference, { ...task, strength })
        const after = measure(proposal.patch)
        let next
        try {
          next = channelLevels(after)
        } catch {
          protectedRange = true
          continue
        }
        if (!protectedLevels(current, next)) {
          protectedRange = true
          if (task.mode !== 'all' || next.high <= current.high + 0.01) continue
          const guarded = rollOff(c, proposal.patch)
          if (!guarded) continue
          const corrected = measure(guarded)
          let protectedSample
          try {
            protectedSample = channelLevels(corrected)
          } catch {
            continue
          }
          if (
            protectedLevels(current, protectedSample) &&
            difference(protectedSample, reference, task.mode) < baseline - 0.0005
          ) {
            return { before, after: corrected, patch: guarded, limited: true, protectedRange: true }
          }
          continue
        }
        if (difference(next, reference, task.mode) < baseline - 0.0005)
          return { ...proposal, before, after, protectedRange, limited: proposal.limited || scale < 1 }
      }
      break
    } finally {
      picture.close()
    }
  }
  throw Error('현재 보정으로 색 차이를 줄이기 어렵습니다. 다른 화면이나 모드를 선택하세요.')
}
