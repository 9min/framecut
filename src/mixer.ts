import type { Clip, Project } from './model.ts'
import { channels } from './tracks.ts'
export const buses = [...channels, 'master'] as const
export type Bus = (typeof buses)[number]
export type Strip = { gain: number; balance: number; mute: boolean; solo: boolean }
export type Mixer = Partial<Record<Bus, Strip>>
export const flat: Strip = { gain: 0, balance: 0, mute: false, solo: false }
export type MixerEdit = { type: 'mixer'; bus: Bus; patch: Partial<Strip> }
export function checkMixer(mixer?: Mixer) {
  if (mixer === undefined) return
  if (!mixer || typeof mixer !== 'object' || Array.isArray(mixer)) throw Error('믹서 정보를 확인하세요.')
  for (const [name, x] of Object.entries(mixer)) {
    if (
      !buses.includes(name as Bus) ||
      !x ||
      !Number.isFinite(x.gain) ||
      x.gain < -60 ||
      x.gain > 12 ||
      !Number.isFinite(x.balance) ||
      Math.abs(x.balance) > 100 ||
      typeof x.mute !== 'boolean' ||
      typeof x.solo !== 'boolean' ||
      (name === 'master' && x.solo)
    )
      throw Error('믹서 설정 범위를 벗어났습니다.')
  }
}
export function activeBus(p: Project, c: Clip) {
  if (!p.mixer) return true
  const lane = c.lane as Bus
  return (
    !p.mixer.master?.mute &&
    !p.mixer[lane]?.mute &&
    (p.mixer[lane]?.solo || !buses.some((bus) => p.mixer![bus]?.solo))
  )
}
export function channelGains(p: Project, c: Clip): [number, number] {
  const m = p.mixer?.master ?? flat,
    t = p.mixer?.[c.lane as Bus] ?? flat
  const gain = 10 ** ((c.gain + t.gain + m.gain) / 20)
  const balance = (x: number, sign: number) => Math.min(1, 1 - (sign * x) / 100)
  return [
    gain * balance(m.balance, 1) * balance(t.balance, 1),
    gain * balance(m.balance, -1) * balance(t.balance, -1),
  ]
}
