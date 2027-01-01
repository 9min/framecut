import { clip, blank, fitAspect, type Asset } from './model.ts'
import { Bank, frames } from './media.ts'
import type { RenderedPictures } from './preview-cache.ts'

// Only continuous playback may substitute pictures. The paused, export and source paths
// always go through the original project. Keep absolute positions at both cache boundaries.
export function preparedFrames(cache: RenderedPictures): typeof frames {
  let usable = true
  return async function* (p, bank, from, end, transparent = false, step = 1) {
    const { a, b } = cache.span
    if (!usable || end === undefined || end <= a || from >= b || transparent || bank.bypassColor) {
      yield* frames(p, bank, from, end, transparent, step)
      return
    }
    if (from < a) yield* frames(p, bank, from, a, false, step)
    const temp = new Bank()
    const [width, height] = fitAspect(p.ratio, cache.size)
    const media: Asset = {
      id: 'prerender',
      name: '미리보기',
      kind: 'video',
      frames: b - a,
      width,
      height,
      hasSound: false,
      poster: '',
      strip: '',
    }
    temp.files = { [media.id]: cache.file }
    const project = { ...blank(), ratio: p.ratio, assets: [media], clips: [clip(media, a)] }
    let cursor = Math.max(from, a)
    const limit = Math.min(b, end)
    try {
      for await (const picture of frames(project, temp, cursor, limit, false, step)) {
        cursor = picture.index + step
        yield picture
      }
    } catch {
      usable = false
      cache.failed()
    } finally {
      temp.dispose()
    }
    if (cursor < end) yield* frames(p, bank, cursor, end, false, step)
  }
}
