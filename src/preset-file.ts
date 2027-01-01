import { checkPresets, type ColorPreset, type PresetEdit } from './color-presets.ts'
import { checkLooks, type Look } from './grade.ts'
import type { Project } from './model.ts'

const format = 'framecut-color'
const invalid = 'Framecut 색상 프리셋 파일을 확인하세요.'
export function presetFile(p: Project, preset: ColorPreset) {
  const { name, values, lut } = preset
  const data: {
    format: string
    version: 1
    name: string
    values: ColorPreset['values']
    lut?: Pick<Look, 'name' | 'rgb' | 'size'> & { amount: number }
  } = {
    format,
    version: 1,
    name,
    values,
  }
  if (lut) {
    const look = p.looks?.find((l) => l.id === lut.look)
    if (!look) throw Error(invalid)
    data.lut = {
      name: look.name.split(/[\\/]/).at(-1)!.slice(-255),
      size: look.size,
      rgb: look.rgb,
      amount: lut.amount,
    }
  }
  return new Blob([JSON.stringify(data)], { type: 'application/json' })
}
export async function readPreset(file: Blob): Promise<Extract<PresetEdit, { type: 'importColorPreset' }>> {
  if (file.size > 1200000) throw Error('색상 프리셋은 1.2MB까지 가져올 수 있습니다.')
  try {
    const data = JSON.parse(await file.text())
    if (
      data?.format !== format ||
      data.version !== 1 ||
      Object.keys(data).some((k) => !['format', 'version', 'name', 'values', 'lut'].includes(k))
    )
      throw Error(invalid)
    const preset: ColorPreset = { name: data.name, values: data.values }
    let look: Look | undefined
    if (data.lut !== undefined) {
      const { name, size, rgb, amount } = data.lut
      if (
        typeof name !== 'string' ||
        name.length > 255 ||
        /[\p{Cc}]/u.test(name) ||
        Object.keys(data.lut).some((k) => !['name', 'size', 'rgb', 'amount'].includes(k))
      )
        throw Error(invalid)
      look = { id: crypto.randomUUID(), name, size, rgb }
      preset.lut = { look: look.id, amount }
    }
    checkPresets([preset], checkLooks({ looks: look ? [look] : [] }))
    return { type: 'importColorPreset', preset, look }
  } catch {
    throw Error(invalid)
  }
}
