import { isAudio as isAudioTrack } from './tracks.ts'
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { type Asset, type Clip } from './model.ts'
import { sourceTime } from './retime.ts'
import { volumeDb } from './volume.ts'
import { fadeLevel } from './fades.ts'
import type { Sources } from './media.ts'

export function useWaveforms(assets: Asset[], files: Sources) {
  const peaks = useRef(new Map<string, Uint8Array>())
  const [, paint] = useState(0)
  useEffect(() => {
    const needed = assets.filter((a) => a.hasSound && !a.peaks && files[a.id] && !peaks.current.has(a.id))
    const seen = new Set(assets.map((a) => a.id))
    for (const id of peaks.current.keys()) if (!seen.has(id)) peaks.current.delete(id)
    if (!needed.length) return
    const worker = new Worker(new URL('./wave.worker.ts', import.meta.url), { type: 'module' })
    function next() {
      const asset = needed.shift()
      if (!asset) {
        worker.terminate()
        return
      }
      worker.postMessage({ asset, file: files[asset.id] })
    }
    worker.onmessage = ({ data }) => {
      if (data.peaks) {
        peaks.current.set(data.id, data.peaks)
        paint((n) => n + 1)
      }
      next()
    }
    next()
    return () => worker.terminate()
  }, [assets, files])
  return peaks.current
}

export const Wave = memo(function Wave({
  asset,
  c,
  peaks,
  width,
}: {
  asset: Asset
  c: Clip
  peaks: number[] | Uint8Array
  width: number
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const length = Math.min(4096, Math.max(8, Math.round(width)))
  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    const isAudio = isAudioTrack(c.lane)
    ctx.clearRect(0, 0, length, 64)
    ctx.fillStyle = isAudio ? '#76b5ff' : '#82e5d1'
    const gain = c.muted ? 0 : Math.pow(10, c.gain / 20)
    const step = Math.max(1, Math.ceil((length / peaks.length) * 1.1))
    for (let i = 0; i < length; i += step) {
      const a = c.offset + (i * c.len) / length
      const b = c.offset + ((i + step) * c.len) / length
      const lo = sourceTime(c, a),
        hi = sourceTime(c, b)
      const from = Math.floor((Math.min(lo, hi) / asset.frames) * peaks.length),
        to = Math.min(peaks.length, Math.ceil((Math.max(lo, hi) / asset.frames) * peaks.length))
      let peak = 0
      for (let j = from; j < to; j++) peak = Math.max(peak, peaks[j] || 0)
      const h = Math.max(1, Math.min(32, peak * 0.41 * gain * fadeLevel(c, a)))
      ctx.fillRect(i, 32 - h, Math.max(0.79, step - 1), h * 2)
    }
    if (c.volume && !c.muted) {
      const y = (db: number) => 4 + ((12 - db) * 56) / 72
      ctx.beginPath()
      ctx.moveTo(0, y(volumeDb(c.volume, c.offset)))
      for (const point of c.volume) {
        if (point.frame < c.offset || point.frame >= c.offset + c.len) continue
        ctx.lineTo(((point.frame - c.offset) * length) / c.len, y(point.db))
      }
      ctx.lineTo(length, y(volumeDb(c.volume, c.offset + c.len)))
      ctx.strokeStyle = '#ffe39b'
      ctx.lineWidth = isAudio ? 2 : 4
      ctx.stroke()
    }
  }, [asset, c, peaks, length])
  return (
    <canvas
      ref={canvas}
      width={length}
      height={64}
      className={'wave ' + (isAudioTrack(c.lane) ? 'music-wave' : 'video-wave')}
      aria-hidden="true"
    />
  )
})
