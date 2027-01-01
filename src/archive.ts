import { rootProject } from './sequences.ts'
import { reconnectExits } from './transitions.ts'
import { id, validate, type Project, type Clip } from './model.ts'
import { inspect, type Sources } from './media.ts'
const signature = 'FRAMECUT1'
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })
const cap = 16 * 1024 * 1024

// One size-prefixed manifest and a sequence of immutable media parts.
// Passing blobs to the constructor lets the browser stream large originals.
export async function backup(p: Project, files: Sources) {
  p = rootProject(p)
  const parts: Blob[] = []
  const manifest = []
  for (const a of p.assets) {
    let b = files[a.id]
    if (!b && a.url) {
      const r = await fetch(a.url)
      if (!r.ok) throw Error(a.name + ' 원본을 열 수 없습니다.')
      b = await r.blob()
    }
    if (!b) throw Error(a.name + ' 원본을 연결하세요.')
    parts.push(b)
    manifest.push({ id: a.id, name: a.name, size: b.size, type: b.type })
  }
  const payload = encoder.encode(JSON.stringify({ ...p, assets: manifest }))
  if (payload.byteLength > cap) throw Error('프로젝트 메타데이터가 너무 큽니다.')
  const header = new DataView(new ArrayBuffer(4))
  header.setUint32(0, payload.byteLength)
  return new Blob([signature, header, payload, ...parts], { type: 'application/octet-stream' })
}
export async function unpack(file: File) {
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
      rig: c.rig?.map((a) => ({ ...a, id: ids.get(a.id) ?? '' })),
      visual: c.visual ? { ...c.visual, id: ids.get(c.visual.id) ?? '' } : undefined,
    }))
  }
  p.clips = remap(p.clips)
  if (p.sequences)
    p.sequences = p.sequences.map((s) => ({ ...s, id: seqIds.get(s.id)!, clips: remap(s.clips) }))
  return { project: reconnectExits(validate(p)), files }
}
export function download(blob: Blob, name: string) {
  const u = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = u
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(u), 60000)
}
