import type { LoudnessMeter } from './loudness.ts'
import { frames, mix, type Bank } from './media.ts'
import { SR, SPF, type Project } from './model.ts'
export const formats = { mp4: 'video/mp4', wav: 'audio/wav', png: 'image/png' }
export type Format = keyof typeof formats
export function wavHeader(n: number) {
  if (!Number.isSafeInteger(n) || n < 1 || 36 + n * 6 > 0xffffffff)
    throw Error('WAV 파일은 4GB 미만으로 구간을 나누세요.')
  const out = new Uint8Array(44)
  const view = new DataView(out.buffer)
  const write = (i: number, text: string) => out.set(new TextEncoder().encode(text), i)
  write(0, 'RIFF')
  view.setUint32(4, 36 + n * 6, true)
  write(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 2, true)
  view.setUint32(24, SR, true)
  view.setUint32(28, SR * 6, true)
  view.setUint16(32, 6, true)
  view.setUint16(34, 24, true)
  write(36, 'data')
  view.setUint32(40, n * 6, true)
  return out
}
export async function deliver(
  format: 'wav' | 'png',
  p: Project,
  bank: Bank,
  a: number,
  b: number,
  w: number,
  h: number,
  handle?: FileSystemFileHandle,
  meter?: LoudnessMeter,
  preview?: () => Promise<void> | undefined,
) {
  const target = await handle?.createWritable()
  try {
    let buffer: ArrayBuffer | undefined
    if (format === 'png') {
      const canvas = new OffscreenCanvas(w, h)
      for await (const frame of frames(p, bank, a, a + 1)) {
        try {
          const held = preview?.()
          if (held) await held
          frame.draw(canvas.getContext('2d', { alpha: false })!)
        } finally {
          frame.close()
        }
      }
      const blob = await canvas.convertToBlob({ type: 'image/png' })
      if (target) await target.write(blob)
      else buffer = await blob.arrayBuffer()
    } else {
      const length = (b - a) * SPF
      const header = wavHeader(length)
      const bytes = 44 + length * 6
      if (!target && bytes > 512 * 1024 * 1024)
        throw Error('512MB를 넘는 WAV는 디스크에 바로 쓰거나 선택 구간을 줄이세요.')
      const out = target ? undefined : new Uint8Array(bytes)
      if (target) await target.write(header)
      else out!.set(header)
      let pos = 44
      let last = 0
      for await (const { samples } of mix(p, bank, a, b)) {
        const held = preview?.()
        if (held) await held
        meter?.push(samples)
        const pcm = new Uint8Array(samples.length * 3)
        for (let i = 0; i < samples.length; i++) {
          const v = Math.min(8388607, Math.max(-8388608, Math.round(samples[i] * 8388608)))
          pcm[i * 3] = v
          pcm[i * 3 + 1] = v >> 8
          pcm[i * 3 + 2] = v >> 16
        }
        if (target) await target.write(pcm)
        else out!.set(pcm, pos)
        pos += pcm.length
        const now = performance.now()
        if (now - last > 100 || pos === bytes) {
          self.postMessage({ progress: pos / bytes })
          last = now
        }
      }
      if (pos !== bytes) throw Error('오디오 샘플 수가 일치하지 않습니다.')
      buffer = out?.buffer
    }
    const before = meter?.finish({ a, b })
    if (target) {
      await target.close()
      self.postMessage({ saved: true, before })
    } else self.postMessage({ buffer, before }, { transfer: [buffer!] })
  } catch (e) {
    await target?.abort().catch(() => {})
    throw e
  }
}
