import { duration, validate } from './model.ts'
import { mediaIds } from './sequences.ts'
import { isOutputRate, isBitrateMbps } from './output-rates.ts'
import { checkEditions } from './delivery-settings.ts'
import type { RenderInput, Info } from './render-queue.ts'

type MediaRef = { id: string; size: number; modified?: number }
export type Recipe = { version: 1; input: Omit<RenderInput, 'files'>; media: MediaRef[]; info: Info }

export function recipe(request: RenderInput, info: Info): Recipe {
  const { files, ...input } = request
  const media = Object.entries(files).map(([id, file]) => ({
    id,
    size: file.size,
    modified: 'lastModified' in file ? (file as File).lastModified : undefined,
  }))
  return { version: 1, input, media, info }
}

export async function readRecipe(row: Recipe, get: (key: string) => Promise<Blob | undefined>) {
  const invalid = '출력 작업을 읽을 수 없습니다. 편집기에서 다시 추가하세요.'
  if (row?.version !== 1 || !row.input || !row.info || !Array.isArray(row.media)) throw Error(invalid)
  const { input, info } = row
  const { p, span, format, size, fps, bitrateMbps, editions } = input
  if (
    !['mp4', 'wav', 'png'].includes(format) ||
    (editions !== undefined && (!Array.isArray(editions) || format !== 'mp4')) ||
    typeof input.checkAudio !== 'boolean' ||
    ![720, 1080, 2160].includes(size) ||
    !isOutputRate(fps) ||
    (bitrateMbps !== undefined && !isBitrateMbps(bitrateMbps)) ||
    !Number.isSafeInteger(span?.a) ||
    !Number.isSafeInteger(span?.b) ||
    span.a < 0 ||
    span.a >= span.b ||
    !info.name ||
    !Number.isSafeInteger(info.revision)
  )
    throw Error(invalid)
  validate(p)
  if (span.b > duration(p) || (format === 'png' && span.b !== span.a + 1)) throw Error(invalid)
  if (editions) checkEditions(p, span, editions)
  const ids = mediaIds(p)
  const refs = new Map(row.media.map((m) => [m.id, m]))
  const files: RenderInput['files'] = {}
  await Promise.all(
    p.assets
      .filter((a) => ids.has(a.id))
      .map(async (asset) => {
        if (asset.url) {
          if (!/^\/demo\/[A-Za-z0-9_-]+\.(mp4|m4a)$/.test(asset.url)) throw Error(invalid)
          return
        }
        const ref = refs.get(asset.id)
        const file = await get(asset.id)
        if (
          !ref ||
          !file ||
          file.size !== ref.size ||
          (ref.modified !== undefined && ref.modified !== (file as File).lastModified)
        )
          throw Error(asset.name + ' 원본이 없거나 변경됐습니다. 해당 프로젝트의 원본을 다시 연결하세요.')
        files[asset.id] = file
      }),
  )
  return { input: { ...input, files }, info }
}
