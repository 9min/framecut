import { reconnectExits } from './transitions.ts'
import { id, validate, type Project, type Clip } from './model.ts'
import { inspect, type Sources } from './media.ts'
import { signature, cap } from './archive.ts'
const decoder = new TextDecoder('utf-8', { fatal: true })
export async function readArchive(file: File) {
  const len = signature.length + 4,
    bytes = await file.slice(0, len).arrayBuffer()
  if (bytes.byteLength !== len || decoder.decode(bytes.slice(0, signature.length)) !== signature)
    throw Error('Framecut 백업 파일을 선택하세요.')
  const size = new DataView(bytes).getUint32(signature.length)
  if (size > cap || size + len > file.size) throw Error('백업 파일이 손상되었습니다.')
  const data = JSON.parse(decoder.decode(await file.slice(len, len + size).arrayBuffer()))
  if (
    data.version !== 1 ||
    !Array.isArray(data.clips) ||
    !Array.isArray(data.assets) ||
    !['16:9', '9:16', '1:1'].includes(data.ratio) ||
    typeof data.title !== 'string' ||
    !Array.isArray(data.markers) ||
    !data.markers.every((v: number) => Number.isSafeInteger(v) && v >= 0) ||
    !data.locks ||
    !data.muted
  )
    throw Error('지원하지 않는 프로젝트입니다.')
  const files: Sources = {}
  const p: Project = { ...data, id: id(), assets: [] }
  const ids = new Map<string, string>()
  let pos = len + size
  for (const a of data.assets) {
    if (
      !Number.isSafeInteger(a.size) ||
      a.size <= 0 ||
      pos + a.size > file.size ||
      ids.has(a.id) ||
      typeof a.name !== 'string'
    )
      throw Error('원본 정보가 올바르지 않습니다.')
    const f = new File([file.slice(pos, pos + a.size)], a.name, { type: a.type })
    const asset = await inspect(f)
    ids.set(a.id, asset.id)
    files[asset.id] = f
    if (a.sourceColor !== undefined) asset.sourceColor = a.sourceColor
    p.assets.push(asset)
    pos += a.size
  }
  if (pos !== file.size) throw Error('백업 파일 크기가 일치하지 않습니다.')
  if (p.focus) throw Error('메인 시퀀스로 저장한 백업을 선택하세요.')
  const seqIds = new Map(p.sequences?.map((x) => [x.id, id()]))
  function remap(clips: Clip[]) {
    const clipIds = new Map(clips.map((c) => [c.id, id()]))
    if (clipIds.size !== clips.length || clips.some((c) => typeof c.id !== 'string' || !c.id))
      throw Error('백업의 클립 ID를 확인하세요.')
    return clips.map((c) => ({
      ...c,
      id: clipIds.get(c.id)!,
      exit: c.exit ? { ...c.exit, target: clipIds.get(c.exit.target) ?? c.exit.target } : undefined,
      asset: ids.get(c.asset) ?? '',
      sequence: c.sequence ? (seqIds.get(c.sequence) ?? '') : undefined,
      pinnedMic: c.pinnedMic ? (ids.get(c.pinnedMic) ?? '') : undefined,
      rig: c.rig?.map((a) => ({ ...a, id: ids.get(a.id) ?? '' })),
      visual: c.visual ? { ...c.visual, id: ids.get(c.visual.id) ?? '' } : undefined,
    }))
  }
  p.clips = remap(p.clips)
  if (p.sequences)
    p.sequences = p.sequences.map((s) => ({ ...s, id: seqIds.get(s.id)!, clips: remap(s.clips) }))
  return { project: reconnectExits(validate(p)), files }
}
