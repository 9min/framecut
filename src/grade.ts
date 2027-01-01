import { validGradient, type Gradient } from './gradient.ts'
import { polygonIssue, type Vertex } from './polygon.ts'
import { isVideo } from './tracks.ts'
import type { Project, Clip } from './model.ts'

export type Look = { id: string; name: string; size: number; rgb: string }
export type Grade = {
  look?: string
  amount?: number
  pixelSize?: number
  feather?: number
  invertMask?: boolean
  matte?: 'ellipse' | 'round' | 'none'
  polygon?: Vertex[]
  gradient?: Gradient
  crop?: { left: number; right: number; top: number; bottom: number }
  chroma?: { color: string; tolerance: number; softness: number }
}
export type GradeEdit =
  | { type: 'grade'; id: string; patch: { [K in keyof Grade]?: Grade[K] | null } }
  | { type: 'importLook'; id: string; look: Look }
export function parseCube(name: string, text: string): Look {
  let size = 0,
    count = 0,
    bytes = new Uint8Array()
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.split('#')[0].trim()
    if (!line || line.startsWith('TITLE ')) continue
    const row = line.split(/\s+/)
    if (row[0] === 'LUT_3D_SIZE') {
      const n = Number(row[1])
      if (size || row.length !== 2 || !Number.isInteger(n) || n < 2 || n > 65)
        throw Error('2~65 크기의 3D LUT를 한 개만 사용하세요.')
      size = n
      bytes = new Uint8Array(n ** 3 * 3)
      continue
    }
    if (row[0] === 'DOMAIN_MIN' || row[0] === 'DOMAIN_MAX') {
      const value = row[0] === 'DOMAIN_MIN' ? 0 : 1
      if (row.length === 4 && row.slice(1).every((v) => Number(v) === value)) continue
      throw Error('입력 범위가 0~1인 SDR LUT를 사용하세요.')
    }
    if (row[0] === 'LUT_3D_INPUT_RANGE' && +row[1] === 0 && +row[2] === 1) continue
    if (!size || row.length !== 3 || row.some((v) => !Number.isFinite(+v)) || count >= bytes.length)
      throw Error('표준 3D .cube 파일을 선택하세요.')
    for (const v of row) bytes[count++] = Math.max(0, Math.min(255, Math.round(+v * 255)))
  }
  if (!size || count !== bytes.length) throw Error('LUT의 색상 개수가 맞지 않습니다.')
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return { id: crypto.randomUUID(), name, size, rgb: btoa(binary) }
}
export function checkLooks(p: Pick<Project, 'looks'>) {
  const ids = new Set<string>()
  for (const l of p.looks ?? []) {
    if (
      !l ||
      typeof l.name !== 'string' ||
      !l.id ||
      typeof l.id !== 'string' ||
      ids.has(l.id) ||
      !Number.isInteger(l.size) ||
      l.size < 2 ||
      l.size > 65 ||
      typeof l.rgb !== 'string' ||
      l.rgb.length !== 4 * l.size ** 3 ||
      /[^a-zA-Z0-9+/]/.test(l.rgb)
    )
      throw Error('프로젝트의 LUT를 확인하세요.')
    ids.add(l.id)
  }
  return ids
}
export function checkGrade(c: Clip, ids: Set<string>) {
  const g = c.grade
  if (g === undefined) return
  const valid = (x: number) => Number.isFinite(x) && x >= 0 && x <= 100
  if (
    !g ||
    !isVideo(c.lane) ||
    typeof g !== 'object' ||
    (g.look !== undefined && !ids.has(g.look)) ||
    (g.amount !== undefined && !valid(g.amount)) ||
    (g.feather !== undefined && (!Number.isInteger(g.feather) || g.feather < 0 || g.feather > 108)) ||
    (g.invertMask !== undefined && typeof g.invertMask !== 'boolean') ||
    (g.pixelSize !== undefined && (!Number.isInteger(g.pixelSize) || g.pixelSize < 4 || g.pixelSize > 216)) ||
    (g.matte !== undefined && !['none', 'ellipse', 'round'].includes(g.matte))
  )
    throw Error('영상 효과 값을 확인하세요.')
  if (g.gradient !== undefined && !validGradient(g.gradient))
    throw Error('그라데이션의 두 점을 1% 이상 떨어뜨리고 유지 구간을 확인하세요.')
  if (g.polygon !== undefined) {
    const issue = polygonIssue(g.polygon)
    if (issue) throw Error(issue)
    if (g.matte && g.matte !== 'none') throw Error('마스크 모양을 하나만 선택하세요.')
  }
  const k = g.chroma,
    r = g.crop
  if (k && (!/^#[\da-f]{6}$/i.test(k.color) || !valid(k.tolerance) || !valid(k.softness)))
    throw Error('크로마 키 설정을 확인하세요.')
  if (
    r &&
    (![r.left, r.top, r.right, r.bottom].every(valid) || r.left + r.right >= 100 || r.top + r.bottom >= 100)
  )
    throw Error('잘라낸 뒤 영상이 남도록 여백을 조정하세요.')
}
export function storeLook(p: Project, look: Look) {
  const same = p.looks?.find((l) => l.rgb === look.rgb)
  if (same) return same.id
  if ((p.looks || []).reduce((n, l) => n + l.rgb.length, 0) + look.rgb.length > 8 * 1024 * 1024)
    throw Error('프로젝트당 LUT 저장 한도는 8MB입니다.')
  p.looks = [...(p.looks || []), look]
  return look.id
}
export function grading(p: Project, c: Clip, a: GradeEdit) {
  const grade = { ...c.grade }
  if (a.type === 'importLook') {
    grade.look = storeLook(p, a.look)
    grade.amount = 100
  } else {
    for (const [k, v] of Object.entries(a.patch)) {
      if (v == null) delete grade[k as keyof Grade]
      else Object.assign(grade, { [k]: v })
    }
    if (a.patch.polygon) {
      if (a.patch.matte && a.patch.matte !== 'none') throw Error('마스크 모양을 하나만 선택하세요.')
      delete grade.matte
    } else if (a.patch.matte !== undefined) delete grade.polygon
    if (
      !grade.polygon &&
      (!grade.matte || grade.matte === 'none') &&
      !Object.values(grade.crop ?? {}).some(Boolean) &&
      (a.patch.polygon === null || a.patch.matte !== undefined) &&
      !a.patch.invertMask
    )
      delete grade.invertMask
    // Inverting an uncropped rectangle would hide the entire frame.
    if (
      a.patch.invertMask &&
      !grade.polygon &&
      a.patch.matte === undefined &&
      (!grade.matte || grade.matte === 'none') &&
      !Object.values(grade.crop ?? {}).some(Boolean)
    )
      grade.matte = 'ellipse'
  }
  return grade
}
