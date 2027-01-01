import { rootProject } from './sequences.ts'
import type { Project } from './model.ts'
import type { Sources } from './media.ts'
export const signature = 'FRAMECUT1'
const encoder = new TextEncoder()
export const cap = 16 * 1024 * 1024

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
    manifest.push({ id: a.id, name: a.name, size: b.size, type: b.type, sourceColor: a.sourceColor })
  }
  const payload = encoder.encode(JSON.stringify({ ...p, assets: manifest }))
  if (payload.byteLength > cap) throw Error('프로젝트 메타데이터가 너무 큽니다.')
  const header = new DataView(new ArrayBuffer(4))
  header.setUint32(0, payload.byteLength)
  return new Blob([signature, header, payload, ...parts], { type: 'application/octet-stream' })
}
export async function unpack(file: File) {
  const { readArchive } = await import('./read-archive.ts').catch(() => {
    throw Error('백업 복원 도구를 열 수 없습니다. 파일을 다시 선택하세요.')
  })
  return readArchive(file)
}
export function download(blob: Blob, name: string) {
  const u = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = u
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(u), 60000)
}
