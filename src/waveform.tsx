import { isAudio as isAudioTrack } from './tracks.ts'
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { type Asset, type Clip } from './model.ts'
import { sourceTime } from './retime.ts'
import { volumeDb } from './volume.ts'
import { fadeLevel } from './fades.ts'
import type { Sources } from './media.ts'

// A source in the library may never appear on the timeline. Only decode
// sound for the open sequence, once per source even across multiple cuts.
export function useWaveforms(assets: Asset[], clips: Clip[], files: Sources) {
  const peaks = useRef(
    new Map<string, { stereo: Uint8Array; left?: Uint8Array; right?: Uint8Array; mono?: Uint8Array }>(),
  )
  const active = useRef<{ worker: Worker; id: string; queue: Asset[] } | null>(null)
  const [, paint] = useState(0)
  useEffect(
    () => () => {
      active.current?.worker.terminate()
      active.current = null
    },
    [],
  )
  useEffect(() => {
    const seen = new Set(assets.map((a) => a.id))
    for (const key of peaks.current.keys()) if (!seen.has(key)) peaks.current.delete(key)
    const used = new Set<string>(),
      routed = new Set<string>()
    for (const c of clips) {
      used.add(c.asset)
      const alt = c.pinnedMic || (c.followAudio && c.visual?.id)
      if (alt) used.add(alt)
      if (c.audioChannels && c.audioChannels !== 'stereo' && c.audioChannels !== 'swap') {
        routed.add(c.asset)
        if (alt) routed.add(alt)
      }
    }
    const queue = assets.filter(
      (a) =>
        used.has(a.id) &&
        a.hasSound &&
        (!a.peaks || routed.has(a.id)) &&
        (files[a.id] || a.url) &&
        !peaks.current.has(a.id),
    )
    const current = active.current
    if (current) {
      if (used.has(current.id)) {
        current.queue = queue.filter((a) => a.id !== current.id)
        return
      }
      current.worker.terminate()
      active.current = null
    }
    if (!queue.length) return
    const worker = new Worker(new URL('./wave.worker.ts', import.meta.url), { type: 'module' })
    const job = { worker, id: '', queue }
    active.current = job
    function next() {
      const asset = job.queue.shift()
      if (!asset) {
        worker.terminate()
        active.current = null
        return
      }
      job.id = asset.id
      worker.postMessage({
        asset: { ...asset, poster: '', strip: '', peaks: undefined },
        file: files[asset.id],
      })
    }
    worker.onmessage = ({ data }) => {
      if (active.current !== job || data.id !== job.id) return
      if (data.peaks) {
        peaks.current.set(data.id, data.peaks)
        paint((n) => n + 1)
      }
      next()
    }
    worker.onerror = () => {
      worker.terminate()
      if (active.current === job) active.current = null
    }
    next()
  }, [assets, clips, files])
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
