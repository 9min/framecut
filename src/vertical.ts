import { cameraFrame } from './camera-time.ts'
import { FPS, edit, id, validate, type Asset, type Project } from './model.ts'
export type Candidate = { asset: Asset; offset: number }
export function openings(p: Project) {
  const first = p.clips.find((c) => c.lane === 'V1' && c.start === 0)
  const firstAsset = p.assets.find((a) => a.id === (first?.visual?.id || first?.asset))
  if (!first || firstAsset?.kind !== 'video') throw Error('V1의 시작에 동영상 클립이 필요합니다.')
  if (p.locks.V1 || p.muted.V1) throw Error('V1을 표시하고 잠금을 해제하세요.')
  const len = Math.min(FPS * 3, first.len)
  const list: Candidate[] = [
    { asset: firstAsset, offset: first.visual ? cameraFrame(first.visual, first.offset) : first.offset },
  ]
  for (const asset of p.assets) {
    if (asset.kind === 'video' && asset !== firstAsset && asset.frames >= len) list.push({ asset, offset: 0 })
  }
  if (list.length < 3) {
    for (const asset of p.assets) {
      if (asset.kind !== 'video' || asset.frames <= len) continue
      const spare = asset.frames - len
      for (const offset of [0, Math.round(spare * 0.5), spare]) {
        if (list.some((c) => c.asset === asset && c.offset === offset)) continue
        list.push({ asset, offset })
        if (list.length === 3) break
      }
      if (list.length >= 3) break
    }
  }
  return { first, len, list: list.slice(0, 3) }
}
export function verticalVersion(p: Project, choice: number, offset?: number) {
  const { first, len, list } = openings(p)
  const option = list[choice]
  if (!option) throw Error('사용할 도입부를 선택하세요.')
  const title = p.title + ' · 세로 ' + String.fromCharCode(65 + choice)
  const doc =
    choice === 0
      ? p
      : edit(p, {
          type: 'take',
          id: first.id,
          asset: option.asset.id,
          offset: offset ?? option.offset,
          a: 0,
          b: len,
        })
  const clips = doc.clips.map((c) => {
    if (c.lane !== 'V1' || c.adjustment || c.sequence) return c
    const a = doc.assets.find((a) => a.id === (c.visual?.id || c.asset))!
    const ar = ((a.width / a.height) * 16) / 9
    const fill = Math.min(800, Math.ceil(Math.max(ar, 1 / ar) * 100 - 0.00001))
    const x = 0,
      y = 0
    return {
      ...c,
      x,
      y,
      scale: fill,
      motion: c.motion?.map((k) => ({ ...k, scale: Math.min(800, (fill * k.scale) / Math.max(1, c.scale)) })),
    }
  })
  return validate({ ...doc, id: id(), title, ratio: '9:16', clips })
}
