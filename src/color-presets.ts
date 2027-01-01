import type { Clip, Project } from './model.ts'
import { checkLooks, storeLook, type Look } from './grade.ts'
import { toneKeys, validTone, type ToneKey } from './tone.ts'
import { members } from './selection.ts'
import { isVideo } from './tracks.ts'

const basic = ['brightness', 'contrast', 'saturation'] as const
export const colorKeys = [...basic, ...toneKeys]
type Values = Record<(typeof basic)[number] | ToneKey, number>
export type ColorPreset = { name: string; values: Values; lut?: { look: string; amount: number } }
export type PresetEdit =
  | { type: 'saveColorPreset'; id: string; name: string; withLut?: boolean; replace?: boolean }
  | { type: 'importColorPreset'; preset: ColorPreset; look?: Look }
  | { type: 'deleteColorPreset'; name: string }
  | { type: 'applyColorPreset'; name: string; ids: string[] }

function validName(name: string) {
  return (
    typeof name === 'string' &&
    name.length > 0 &&
    name.length <= 60 &&
    name.trim() === name &&
    !/[\p{Cc}\p{Cf}]/u.test(name)
  )
}
const only = (x: object, keys: readonly string[]) =>
  !!x && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).every((k) => keys.includes(k))

export function checkPresets(list: ColorPreset[] | undefined, looks: Set<string>) {
  if (list === undefined) return
  if (!Array.isArray(list) || list.length > 100) throw Error('색상 프리셋은 100개까지 저장할 수 있습니다.')
  const names = new Set<string>()
  for (const item of list) {
    if (!only(item, ['name', 'values', 'lut']) || !validName(item.name) || names.has(item.name))
      throw Error('색상 프리셋 이름은 중복 없이 1~60자로 지정하세요.')
    names.add(item.name)
    const { values, lut } = item
    if (
      !only(values, colorKeys) ||
      !colorKeys.every((k) => Number.isFinite(values[k])) ||
      !validTone(values, true) ||
      !basic.every((k) => values[k] >= 0 && values[k] <= 200)
    )
      throw Error('색상 프리셋 수치를 확인하세요.')
    if (
      lut !== undefined &&
      (!only(lut, ['look', 'amount']) ||
        !looks.has(lut.look) ||
        !Number.isFinite(lut.amount) ||
        lut.amount < 0 ||
        lut.amount > 100)
    )
      throw Error('프리셋의 LUT와 강도를 확인하세요.')
  }
}
export function capturePreset(c: Clip, name: string, withLut = true): ColorPreset {
  if (!isVideo(c.lane)) throw Error('색상 보정을 저장할 영상을 선택하세요.')
  const values = Object.fromEntries(colorKeys.map((k) => [k, c[k] ?? 0])) as Values
  const lut = withLut && c.grade?.look ? { look: c.grade.look, amount: c.grade.amount ?? 100 } : undefined
  return { name, values, lut }
}
export function changePresets(p: Project, a: Exclude<PresetEdit, { type: 'applyColorPreset' }>) {
  const list = p.colorPresets ?? []
  const name = a.type === 'importColorPreset' ? a.preset.name : a.name
  const exists = list.some((item) => item.name === name)
  const rest = list.filter((item) => item.name !== name)
  if (a.type === 'deleteColorPreset') {
    if (!exists) throw Error('삭제할 색상 프리셋을 찾을 수 없습니다.')
    return { ...p, colorPresets: rest }
  }
  if (exists && !(a.type === 'saveColorPreset' && a.replace)) throw Error('이미 사용 중인 프리셋 이름입니다.')
  const next = { ...p, colorPresets: rest }
  if (a.type === 'saveColorPreset') {
    const c = p.clips.find((x) => x.id === a.id)
    if (!c) throw Error('색상 보정을 저장할 영상을 선택하세요.')
    rest.push(capturePreset(c, name, a.withLut))
  } else {
    const { preset, look } = a
    if (!!preset.lut !== !!look || preset.lut?.look !== look?.id)
      throw Error('프리셋과 LUT가 일치하지 않습니다.')
    rest.push(
      look && preset.lut ? { ...preset, lut: { ...preset.lut, look: storeLook(next, look) } } : preset,
    )
  }
  checkPresets(rest, checkLooks(next))
  return next
}
export function presetTargets(p: Project, ids: string[]) {
  const clips = members(p, ids)
  const found = new Set(clips.map((c) => c.id))
  const videos = clips.filter((c) => isVideo(c.lane))
  if (!videos.length || !ids.every((id) => found.has(id))) throw Error('색상을 적용할 영상을 선택하세요.')
  const locked = videos.find((c) => p.locks[c.lane])
  if (locked) throw Error(locked.lane + ' 트랙이 잠겨 있습니다.')
  return videos
}
export function applyPreset(p: Project, a: Extract<PresetEdit, { type: 'applyColorPreset' }>) {
  const preset = p.colorPresets?.find((v) => v.name === a.name)
  if (!preset) throw Error('저장한 색상 프리셋 이름을 확인하세요.')
  const targets = new Set(presetTargets(p, a.ids))
  return p.clips.map((c) =>
    targets.has(c)
      ? { ...c, ...preset.values, grade: preset.lut ? { ...c.grade, ...preset.lut } : c.grade }
      : c,
  )
}
