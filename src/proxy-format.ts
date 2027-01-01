import type { PreviewRate } from './playback.ts'

// Original 30 fps files keep their name. A distinct extension keeps even
// IDs ending in ".60" unambiguous without opening a decoder during startup.
export const proxyName = (id: string, rate: PreviewRate) => id + (rate === 60 ? '.60.m4v' : '.mp4')
export const proxyRate = (file: Blob): PreviewRate =>
  file instanceof File && file.name.endsWith('.60.m4v') ? 60 : 30
export const proxyBitrate = (rate: PreviewRate) => (rate === 60 ? 3800000 : 2300000)

export async function findProxy(dir: FileSystemDirectoryHandle, id: string) {
  for (const rate of [30, 60] as const) {
    try {
      const file = await (await dir.getFileHandle(proxyName(id, rate))).getFile()
      if (file.size) return file
    } catch {
      // Missing and aborted writes do not block reading the other rate.
    }
  }
}
