import type { Frame } from './media.ts'

// One owner per missing handle. The playback queue may skip, paint or close
// its borrowed views in any order, even after the parent reader has stopped.
export function holdFrame(source: Frame) {
  let count = 1
  const drop = () => {
    if (!--count) source.close()
  }
  return {
    acquire(): Frame {
      count++
      let closed = false
      return {
        ...source,
        close: () => {
          if (!closed) drop()
          closed = true
        },
      }
    },
    release: drop,
  }
}
