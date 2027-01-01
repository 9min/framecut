import assert from 'node:assert/strict'
import test from 'node:test'
import { blank, clip, SR, SPF, stop } from '../src/model.ts'
import { audioPlan } from '../src/audio-plan.ts'
import { channelGains, flat } from '../src/mixer.ts'
import { mix } from '../src/media.ts'
import { fadeLevel } from '../src/fades.ts'
const stereo = { id: 'x', kind: 'audio', hasSound: true, frames: 30 }
const mono = { ...stereo, id: 'y' }
const muted = { ...stereo, id: 'm', hasSound: false }
const a = {
  ...clip(stereo, 5, 'A1'),
  len: 20,
  offset: 4,
  fadeOut: { a: 17, b: 24 },
  volume: [
    { frame: 6, db: -3 },
    { frame: 20, db: 2 },
  ],
}
const b = { ...clip(mono, 0, 'A2'), len: 15, offset: 3, gain: -4, fadeIn: { a: 3, b: 12 } }
const c = { ...clip(mono, 19, 'A2'), len: 3, offset: 22 }
const p = {
  ...blank(),
  assets: [stereo, mono, muted],
  clips: [a, b, c, clip(muted, 20, 'A3')],
  mixer: { master: { ...flat, gain: -2 }, A1: { ...flat, balance: -18 } },
}
test('audio plan respects solo, mute, silent sources, gaps and the requested window', () => {
  const plan = audioPlan(p, 3, 19)
  assert.equal(plan.count, 2)
  assert.deepEqual(
    plan.block(3, 5).map((e) => e.clip),
    [b],
  )
  assert.deepEqual(
    plan.block(5, 10).map((e) => e.clip),
    [a, b],
  )
  assert.deepEqual(
    plan.block(16, 19).map((e) => e.clip),
    [a],
  )
  assert.equal(audioPlan({ ...p, mixer: { A1: { ...flat, solo: true } } }, 0, 30).count, 1)
  assert.equal(audioPlan({ ...p, muted: { A1: true } }, 15, 19).count, 0)
  assert.equal(audioPlan({ ...p, mixer: { master: { ...flat, mute: true } } }, 0, 30).count, 0)
  assert.equal(
    audioPlan(
      {
        ...p,
        clips: [
          { ...a, disabled: true },
          { ...b, clock: { from: 0 } },
          { ...c, muted: true },
        ],
      },
      0,
      30,
    ).count,
    0,
  )
})
test('native stereo and 44.1 kHz mono match a scalar sample reference through fades and gain automation', async () => {
  // Alternating decoder packet sizes exercise reusable buffers and carry-over at block edges.
  const streams = { x: 48000, y: 44100 }
  const packets = {}
  let opened = 0,
    closed = 0
  for (const [id, sampleRate] of Object.entries(streams)) {
    const sizes = [sampleRate * 0.2, sampleRate * 0.1, sampleRate * 0.5, sampleRate * 0.2]
    let pos = 0
    packets[id] = sizes.map((size) => {
      const timestamp = pos / sampleRate
      const planes = Array.from({ length: id === 'x' ? 2 : 1 }, (_, k) =>
        Float32Array.from({ length: size }, (_, i) => 0.19 * Math.sin((pos + i) * (0.3 + k / 5))),
      )
      pos += size
      return {
        numberOfFrames: size,
        numberOfChannels: planes.length,
        timestamp,
        sampleRate,
        planes,
        close() {
          closed++
        },
        copyTo(out, { planeIndex }) {
          out.set(planes[planeIndex])
        },
      }
    })
  }
  const bank = {
    get: ({ id }) => ({
      origin: 0,
      audio: {
        async *samples() {
          for (const a of packets[id]) {
            opened++
            yield a
          }
        },
      },
    }),
  }
  const from = 2,
    end = 23
  const result = new Float32Array((end - from) * SPF * 2)
  for await (const s of mix(p, bank, from, end)) {
    result.set(s.samples, (Math.round(s.timestamp * 30) - from) * SPF * 2)
  }
  assert.equal(opened, closed)
  const ref = new Float32Array(result.length)
  for (const item of [a, b, c]) {
    const gain = channelGains(p, item)
    for (const packet of packets[item.asset]) {
      const start = (item.start - item.offset) * SPF + Math.round(packet.timestamp * SR)
      for (let ch = 0; ch < 2; ch++) {
        const src = packet.planes[ch] || packet.planes[0]
        const last = Math.min(
          end * SPF,
          stop(item) * SPF,
          start + Math.round((src.length * SR) / packet.sampleRate),
        )
        for (let i = Math.max(from * SPF, start, item.start * SPF); i < last; i++) {
          const x = ((i - start) * packet.sampleRate) / SR
          const j = Math.min(src.length - 1, Math.floor(x))
          const env = fadeLevel(item, i / SPF - item.start + item.offset)
          ref[(i - from * SPF) * 2 + ch] +=
            gain[ch] * env * (src[j] + (src[Math.min(j + 1, src.length - 1)] - src[j]) * (x - j))
        }
      }
    }
  }
  assert.ok(Buffer.from(result.buffer).equals(Buffer.from(ref.buffer)))
})
